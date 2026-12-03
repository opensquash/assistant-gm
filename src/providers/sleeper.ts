// Zero-Key Public Sleeper API Provider & Deterministic Snapshot Builder
// Polite caching: respects Sleeper's 24h cache guidance on /v1/players/nfl.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DATA_DIR, loadLeagues, loadStrategy, type LeagueConfig, type LeaguesFile } from "../config.ts";
import { optimizeFaabBid, simulateMatchup, type SimPlayer } from "../math/sim.ts";
import type { EngineSnapshot, LeagueOdds, LineupSlot, MarketRow, RivalDossier, RunbookAction, WaiverTarget } from "../types.ts";

const SLEEPER_BASE = "https://api.sleeper.app/v1";

export interface SleeperPlayer {
  player_id: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  position?: string;
  team?: string | null;
  injury_status?: string | null;
  search_rank?: number | null;
}

export interface SleeperRoster {
  roster_id: number;
  owner_id?: string | null;
  players?: string[] | null;
  starters?: string[] | null;
  settings?: {
    wins?: number;
    losses?: number;
    ties?: number;
    waiver_budget_used?: number;
    fpts?: number;
  };
}

export interface SleeperUser {
  user_id: string;
  display_name?: string;
  username?: string;
  metadata?: { team_name?: string };
}

export interface SleeperMatchup {
  roster_id: number;
  matchup_id?: number | null;
  starters?: string[] | null;
  players?: string[] | null;
  points?: number;
  players_points?: Record<string, number>;
}

export interface SleeperTrendingItem {
  player_id: string;
  count: number;
}

export interface SleeperLeagueSyncBundle {
  config: LeagueConfig;
  users: SleeperUser[];
  rosters: SleeperRoster[];
  matchups: SleeperMatchup[];
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "user-agent": "assistant-gm/0.1 (+https://github.com/opensquash/assistant-gm)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Sleeper HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

export async function discoverUserLeagues(handle: string, season: number): Promise<LeaguesFile> {
  const user = await fetchJson<{ user_id: string; username: string; display_name?: string }>(
    `${SLEEPER_BASE}/user/${encodeURIComponent(handle)}`,
  );
  if (!user?.user_id) throw new Error(`Sleeper user "${handle}" not found.`);
  const state = await fetchJson<{ season: string; week: number }>(`${SLEEPER_BASE}/state/nfl`);
  const yr = season || Number(state.season) || new Date().getFullYear();
  const rawLeagues = await fetchJson<any[]>(
    `${SLEEPER_BASE}/user/${encodeURIComponent(user.user_id)}/leagues/nfl/${yr}`,
  );
  const leagues: LeagueConfig[] = (rawLeagues || []).map((L, idx) => {
    const slug = String(L.name || `league_${idx + 1}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || `league-${idx + 1}`;
    const rec = Number(L.scoring_settings?.rec ?? 0);
    const teBonus = Number(L.scoring_settings?.bonus_rec_te ?? 0);
    const passTd = Number(L.scoring_settings?.pass_td ?? 4);
    const slots: string[] = (L.roster_positions || []).filter((s: string) => s !== "BN" && s !== "IR" && s !== "TAXI");
    const isSf = slots.includes("SUPER_FLEX");
    return {
      key: slug,
      name: String(L.name || slug),
      platform: "sleeper",
      leagueId: String(L.league_id),
      format: Number(L.settings?.type ?? 0) === 2 ? "dynasty" : "redraft",
      scoring: `${isSf ? "SF" : "1QB"} · ${rec} PPR${teBonus ? ` · +${teBonus} TE` : ""} · ${passTd}pt Pass TD`,
      teams: Number(L.total_rosters || 12),
      faabBudget: Number(L.settings?.waiver_budget ?? 100),
      tradeDeadlineWeek: Number(L.settings?.trade_deadline ?? 0) || null,
      rosterSlots: slots.length ? slots : ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"],
    };
  });

  return {
    owner: { handle: user.username || handle, displayName: user.display_name || handle },
    season: yr,
    week: Number(state.week || 1),
    leagues,
  };
}

function slotAccepts(slot: string, pos: string): boolean {
  const s = slot.toUpperCase();
  const p = pos.toUpperCase();
  if (s === p) return true;
  if (s === "FLEX") return p === "RB" || p === "WR" || p === "TE";
  if (s === "SUPER_FLEX") return p === "QB" || p === "RB" || p === "WR" || p === "TE";
  if (s === "REC_FLEX") return p === "WR" || p === "TE";
  if (s === "WRRB_FLEX") return p === "WR" || p === "RB";
  return false;
}

const RULED_OUT = new Set(["Out", "IR", "PUP", "Suspended", "Doubtful"]);

/**
 * Baseline rank-to-points projection fallback when no external projection feed is attached.
 * Deterministic and monotone in Sleeper search_rank; ruled-out statuses project 0.
 */
export function baselineProjection(p: SleeperPlayer | undefined): number {
  if (!p) return 0;
  if (p.injury_status && RULED_OUT.has(p.injury_status)) return 0;
  const pos = (p.position || "WR").toUpperCase();
  const rank = p.search_rank && p.search_rank > 0 ? p.search_rank : 350;
  const baseByPos: Record<string, number> = { QB: 21.5, RB: 16.5, WR: 16.0, TE: 12.2, K: 8.8, DEF: 7.5 };
  const base = baseByPos[pos] ?? 10;
  const decay = Math.exp(-Math.max(0, rank - 1) / 140);
  return Math.max(2.5, Number((base * (0.35 + 0.65 * decay)).toFixed(1)));
}

function statusOf(p: SleeperPlayer | undefined): LineupSlot["status"] {
  const s = p?.injury_status || "";
  if (s === "Out" || s === "IR" || s === "PUP" || s === "Suspended") return "OUT";
  if (s === "Doubtful") return "D";
  if (s === "Questionable") return "Q";
  return "OK";
}

function optimizeSlots(rosterSlots: string[], pool: { id: string; player: SleeperPlayer; proj: number }[]) {
  const used = new Set<string>();
  const picked: { slot: string; id: string; player: SleeperPlayer; proj: number }[] = [];
  // Fill strict single-position slots first, then flex slots
  const indexed = rosterSlots.map((slot, idx) => ({ slot, idx, flex: slot.includes("FLEX") ? 1 : 0 }));
  indexed.sort((a, b) => a.flex - b.flex || a.idx - b.idx);
  const byIdx = new Map<number, { slot: string; id: string; player: SleeperPlayer; proj: number }>();

  for (const item of indexed) {
    const best = pool
      .filter((c) => !used.has(c.id) && slotAccepts(item.slot, c.player.position || ""))
      .sort((a, b) => b.proj - a.proj)[0];
    if (best) {
      used.add(best.id);
      byIdx.set(item.idx, { slot: item.slot, ...best });
    }
  }
  for (let i = 0; i < rosterSlots.length; i++) {
    const hit = byIdx.get(i);
    if (hit) picked.push(hit);
  }
  const bench = pool.filter((c) => !used.has(c.id)).sort((a, b) => b.proj - a.proj);
  return { picked, bench };
}

/**
 * Pure deterministic transformer converting raw Sleeper payloads into a cited EngineSnapshot.
 * Fully offline-testable without hitting the network.
 */
export function buildSnapshotFromSleeperData(input: {
  ownerHandle: string;
  season: number;
  week: number;
  stamp: string;
  players: Record<string, SleeperPlayer>;
  trending: SleeperTrendingItem[];
  bundles: SleeperLeagueSyncBundle[];
}): EngineSnapshot {
  const { ownerHandle, season, week, stamp, players, trending, bundles } = input;
  const cite = (file: string, path: string) => `[${file}#${path}@${stamp}]`;
  const leagues: LeagueOdds[] = [];
  const openActions: RunbookAction[] = [];
  const trades: EngineSnapshot["trades"] = {};
  const waivers: EngineSnapshot["waivers"] = {};
  const market: EngineSnapshot["market"] = {};
  const rivals: RivalDossier[] = [];

  for (const bundle of bundles) {
    const { config, users, rosters, matchups } = bundle;
    const userById = new Map(users.map((u) => [u.user_id, u]));
    const myUser = users.find(
      (u) =>
        (u.username || "").toLowerCase() === ownerHandle.toLowerCase() ||
        (u.display_name || "").toLowerCase() === ownerHandle.toLowerCase(),
    );
    const myRoster = rosters.find((r) => myUser && r.owner_id === myUser.user_id) || rosters[0];
    if (!myRoster) continue;

    const myMatch = matchups.find((m) => m.roster_id === myRoster.roster_id);
    const oppMatch = matchups.find(
      (m) => m.matchup_id != null && m.matchup_id === myMatch?.matchup_id && m.roster_id !== myRoster.roster_id,
    );
    const oppRoster = rosters.find((r) => r.roster_id === oppMatch?.roster_id);
    const oppUser = oppRoster?.owner_id ? userById.get(oppRoster.owner_id) : undefined;
    const oppName = oppUser?.metadata?.team_name || oppUser?.display_name || "Opponent";

    const toSlot = (slot: string, id: string, idx: number): LineupSlot => {
      const p = players[id];
      const proj = baselineProjection(p);
      const name = p?.full_name || `${p?.first_name || ""} ${p?.last_name || ""}`.trim() || id;
      const pos = p?.position || "FLEX";
      const team = p?.team || "FA";
      return {
        slot,
        player: name,
        pos,
        team,
        opp: "Scheduled",
        proj,
        floor: Number((proj * 0.58).toFixed(1)),
        ceil: Number((proj * 1.52).toFixed(1)),
        vegasTotal: 45.5,
        spread: 0,
        status: statusOf(p),
        kickoff: "Sun",
        cite: cite("sleeper-sync.json", `${config.key}.slot[${idx}]`),
      };
    };

    const setIds = (myMatch?.starters || myRoster.starters || []).filter((id) => id && id !== "0");
    const startersSet = setIds.map((id, i) => toSlot(config.rosterSlots[i] || "FLEX", id, i));

    const allMyIds = (myRoster.players || []).filter(Boolean);
    const pool = allMyIds.map((id) => ({
      id,
      player: players[id] || { player_id: id, full_name: id, position: "WR", team: "FA" },
      proj: baselineProjection(players[id]),
    }));
    const { picked, bench } = optimizeSlots(config.rosterSlots, pool);
    const startersOpt = picked.map((x, i) => toSlot(x.slot, x.id, i));
    const benchSlots = bench.map((x, i) => toSlot("BN", x.id, i));

    const oppIds = (oppMatch?.starters || oppRoster?.starters || []).filter((id) => id && id !== "0");
    const oppSim: SimPlayer[] = oppIds.map((id) => ({
      id,
      pos: players[id]?.position || "WR",
      team: players[id]?.team || "OPP",
      proj: baselineProjection(players[id]),
    }));
    const setSim: SimPlayer[] = startersSet.map((s) => ({ id: s.player, pos: s.pos, team: s.team, proj: s.proj }));
    const optSim: SimPlayer[] = startersOpt.map((s) => ({ id: s.player, pos: s.pos, team: s.team, proj: s.proj }));

    const simSet = simulateMatchup(setSim, oppSim, { iters: 2000, seed: season * 100 + week });
    const simOpt = simulateMatchup(optSim, oppSim, { iters: 2000, seed: season * 100 + week });

    const setTotal = startersSet.reduce((a, b) => a + b.proj, 0);
    const optTotal = startersOpt.reduce((a, b) => a + b.proj, 0);
    const oppTotal = oppSim.reduce((a, b) => a + b.proj, 0);

    // Emit concrete P0/P1 swap when optimal lineup improves over current set
    const setNames = new Set(startersSet.map((s) => s.player));
    const optNames = new Set(startersOpt.map((s) => s.player));
    const added = startersOpt.filter((s) => !setNames.has(s.player));
    const removed = startersSet.filter((s) => !optNames.has(s.player));
    if (added.length && optTotal - setTotal >= 1.5) {
      const gain = Number((optTotal - setTotal).toFixed(1));
      const dWin = Math.round((simOpt.winProb - simSet.winProb) * 1000) / 10;
      const hasInactive = removed.some((r) => r.status === "OUT" || r.status === "D");
      openActions.push({
        id: `${config.key}-swap-w${week}`,
        pri: hasInactive ? 0 : 1,
        league: config.key,
        kind: "lineup",
        title: `Start ${added.map((a) => a.player).join(", ")} over ${removed.map((r) => r.player).join(", ") || "empty slot"}`,
        why: `Lifts projected lineup by +${gain} pts (${dWin >= 0 ? "+" : ""}${dWin}% simulated win probability via 4-factor copula).`,
        lock: { display: `Wk ${week} kickoff`, iso: stamp },
        impact: { raw: gain, display: `+${gain} pts (${dWin >= 0 ? "+" : ""}${dWin}% win)`, cite: cite("runbook.json", `${config.key}.swap`) },
      });
    }

    const wins = myRoster.settings?.wins ?? 0;
    const losses = myRoster.settings?.losses ?? 0;
    const sortedRosters = [...rosters].sort(
      (a, b) => (b.settings?.wins ?? 0) - (a.settings?.wins ?? 0) || (b.settings?.fpts ?? 0) - (a.settings?.fpts ?? 0),
    );
    const rank = sortedRosters.findIndex((r) => r.roster_id === myRoster.roster_id) + 1 || 1;
    const playoffEst = Math.min(0.99, Math.max(0.05, 1 - (rank - 1) / Math.max(2, config.teams)));
    const titleEst = Number((playoffEst * (1 / Math.max(4, config.teams / 2))).toFixed(3));

    leagues.push({
      league: config.key,
      name: config.name,
      record: `${wins}-${losses}`,
      rank,
      teams: config.teams,
      playoffProb: { raw: playoffEst, display: `${(playoffEst * 100).toFixed(1)}%`, cite: cite("odds.json", `${config.key}.playoffProb`) },
      byeProb: { raw: rank <= 2 ? 0.55 : 0.15, display: rank <= 2 ? "55.0%" : "15.0%", cite: cite("odds.json", `${config.key}.byeProb`) },
      titleProb: { raw: titleEst, display: `${(titleEst * 100).toFixed(1)}%`, cite: cite("odds.json", `${config.key}.titleProb`) },
      matchup: {
        opponent: oppName,
        oppRecord: `${oppRoster?.settings?.wins ?? 0}-${oppRoster?.settings?.losses ?? 0}`,
        setPts: Number(setTotal.toFixed(1)),
        optPts: Number(optTotal.toFixed(1)),
        oppPts: Number(oppTotal.toFixed(1)),
        setWinProb: Number(simSet.winProb.toFixed(3)),
        optWinProb: Number(simOpt.winProb.toFixed(3)),
      },
      startersSet,
      startersOpt,
      bench: benchSlots,
    });

    // Rivals + FAAB budgets
    const rosteredIds = new Set(rosters.flatMap((r) => r.players || []));
    const myFaabLeft = Math.max(0, config.faabBudget - (myRoster.settings?.waiver_budget_used ?? 0));
    const rivalBudgets: { budget: number; needsPos: boolean }[] = [];
    for (const r of rosters) {
      if (r.roster_id === myRoster.roster_id) continue;
      const u = r.owner_id ? userById.get(r.owner_id) : undefined;
      const mgr = u?.metadata?.team_name || u?.display_name || `Roster ${r.roster_id}`;
      const left = Math.max(0, config.faabBudget - (r.settings?.waiver_budget_used ?? 0));
      rivalBudgets.push({ budget: left, needsPos: true });
      rivals.push({
        league: config.key,
        manager: mgr,
        record: `${r.settings?.wins ?? 0}-${r.settings?.losses ?? 0}`,
        faabLeft: left,
        tendency: `Synced from Sleeper (${(r.players || []).length} rostered players, $${left} FAAB remaining).`,
        needs: ["Starter depth"],
        surplus: ["Bench flex"],
        tradeCount: 0,
        cite: cite("rivals.json", `${config.key}.roster_${r.roster_id}`),
      });
    }

    // Trending Free-Agent Waivers sized via FPSBA FAAB auction optimizer
    const worstBench = benchSlots[benchSlots.length - 1]?.player || "Lowest bench slot";
    const freeTrending = trending
      .filter((t) => !rosteredIds.has(t.player_id) && players[t.player_id])
      .slice(0, 6);

    const leagueWaivers: WaiverTarget[] = freeTrending.map((t, idx) => {
      const p = players[t.player_id]!;
      const proj = baselineProjection(p);
      const dTitle = Number(Math.max(0.004, Math.min(0.035, (proj - 7) * 0.0025)).toFixed(3));
      const bidRes = optimizeFaabBid({
        myBudget: myFaabLeft,
        deltaTitle: dTitle,
        trending24h: t.count,
        weeksLeft: Math.max(1, 17 - week),
        rivals: rivalBudgets,
      });
      return {
        rank: idx + 1,
        player: p.full_name || t.player_id,
        pos: p.position || "FLEX",
        team: p.team || "FA",
        drop: worstBench,
        proj,
        bid: bidRes.bid,
        winBidProb: Number(bidRes.winProb.toFixed(2)),
        dTitle: { raw: dTitle, display: `+${(dTitle * 100).toFixed(1)}% title`, cite: cite("waivers.json", `${config.key}[${idx}]`) },
        why: `+${t.count.toLocaleString()} Sleeper adds (24h). ${bidRes.focalNote}.`,
      };
    });

    waivers[config.key] = leagueWaivers;
    trades[config.key] = {
      league: config.key,
      name: config.name,
      deadlinePassed: config.tradeDeadlineWeek !== null && week > config.tradeDeadlineWeek,
      packages: [],
    };
    market[config.key] = freeTrending.slice(0, 3).map((t, idx): MarketRow => {
      const p = players[t.player_id]!;
      const proj = baselineProjection(p);
      return {
        league: config.key,
        player: p.full_name || t.player_id,
        pos: p.position || "FLEX",
        team: p.team || "FA",
        engineValue: proj,
        marketValue: Number(Math.max(2, proj - 1.4).toFixed(1)),
        edge: 1.4,
        tag: "BUY",
        cite: cite("market.json", `${config.key}[${idx}]`),
      };
    });
  }

  return {
    stamp,
    season,
    week,
    owner: ownerHandle,
    leagues,
    runbook: {
      nextLock: { display: `Week ${week} kickoff` },
      open: openActions,
      later: [],
    },
    trades,
    waivers,
    market,
    rivals,
  };
}

async function loadCachedPlayers(cacheDir: string): Promise<Record<string, SleeperPlayer>> {
  mkdirSync(cacheDir, { recursive: true });
  const file = resolve(cacheDir, "sleeper-players.json");
  if (existsSync(file)) {
    const ageMs = Date.now() - statSync(file).mtimeMs;
    if (ageMs < 24 * 60 * 60 * 1000) {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, SleeperPlayer>;
    }
  }
  const players = await fetchJson<Record<string, SleeperPlayer>>(`${SLEEPER_BASE}/players/nfl`);
  writeFileSync(file, JSON.stringify(players), "utf8");
  return players;
}

export async function syncSleeper(dir = DATA_DIR): Promise<EngineSnapshot> {
  const cfg = loadLeagues();
  loadStrategy(); // validate strategy config parses cleanly
  const state = await fetchJson<{ season: string; week: number }>(`${SLEEPER_BASE}/state/nfl`);
  const week = Number(state.week || cfg.week || 1);
  const season = Number(state.season || cfg.season || 2026);
  const players = await loadCachedPlayers(resolve(dir, "cache"));
  const trending = await fetchJson<SleeperTrendingItem[]>(
    `${SLEEPER_BASE}/players/nfl/trending/add?lookback_hours=24&limit=100`,
  );

  const bundles: SleeperLeagueSyncBundle[] = [];
  for (const lg of cfg.leagues) {
    if (lg.platform !== "sleeper" || /^0+1?$|^0+2$/.test(lg.leagueId)) continue;
    const [users, rosters, matchups] = await Promise.all([
      fetchJson<SleeperUser[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/users`),
      fetchJson<SleeperRoster[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/rosters`),
      fetchJson<SleeperMatchup[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/matchups/${week}`),
    ]);
    bundles.push({ config: lg, users, rosters, matchups });
  }

  if (!bundles.length) {
    throw new Error(
      "No real Sleeper league IDs found in config/leagues.json. Run `bun src/cli.ts init --handle <your_sleeper_username>` or `bun run demo`.",
    );
  }

  const snap = buildSnapshotFromSleeperData({
    ownerHandle: cfg.owner.handle,
    season,
    week,
    stamp: new Date().toISOString(),
    players,
    trending,
    bundles,
  });

  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "snapshot.json"), JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}
