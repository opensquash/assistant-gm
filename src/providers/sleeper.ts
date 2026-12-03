// Zero-Key Public Sleeper Deep Sync + FF Data Feeds & Deterministic Snapshot Builder
// Polite caching: respects Sleeper's 24h cache guidance on /v1/players/nfl,
// pulls Sleeper weekly projections, transactions, traded_picks, trending adds/drops,
// FantasyCalc consensus trade values, and nflverse schedule/Vegas/snap feeds.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyzeLeagueRosters,
  buildMarketArbitrage,
  generateTradePackages,
  lookupMarketValue,
  type RosterAsset,
  type SleeperTradedPick,
  type SleeperTransaction,
} from "../analytics/trades.ts";
import {
  DATA_DIR,
  loadLeagues,
  loadStrategy,
  type LeagueConfig,
  type LeaguesFile,
  type StrategyFile,
} from "../config.ts";
import { optimizeFaabBid, simulateMatchup, type SimPlayer } from "../math/sim.ts";
import type {
  EngineSnapshot,
  LeagueOdds,
  LineupSlot,
  RivalDossier,
  RunbookAction,
  WaiverTarget,
} from "../types.ts";
import {
  fetchFantasyCalcValues,
  fetchNflverseSchedule,
  fetchNflverseSnaps,
  fetchSleeperProjections,
  normalizePlayerKey,
  normalizeTeam,
  parseScoringProfile,
  type FantasyCalcEntry,
  type SleeperProjectionEntry,
  type TeamGameContext,
} from "./feeds.ts";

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

export interface MarketValueIndex {
  bySleeperId: Record<string, FantasyCalcEntry>;
  byNamePos: Record<string, FantasyCalcEntry>;
}

export interface SleeperLeagueSyncBundle {
  config: LeagueConfig;
  users: SleeperUser[];
  rosters: SleeperRoster[];
  matchups: SleeperMatchup[];
  transactions?: SleeperTransaction[];
  tradedPicks?: SleeperTradedPick[];
  projections?: Record<string, SleeperProjectionEntry>;
  marketValues?: MarketValueIndex;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "user-agent": "sleeper-gm/0.2 (+https://github.com/opensquash/sleeper-gm)" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Sleeper HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

async function fetchJsonOptional<T>(url: string, fallback: T): Promise<T> {
  try {
    return await fetchJson<T>(url);
  } catch {
    return fallback;
  }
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

function resolveProjection(
  playerId: string,
  player: SleeperPlayer | undefined,
  projections: Record<string, SleeperProjectionEntry> | undefined,
  isBye: boolean,
): { proj: number; floor: number; ceil: number; opponent?: string } {
  if (isBye) return { proj: 0, floor: 0, ceil: 0 };
  if (player?.injury_status && RULED_OUT.has(player.injury_status)) {
    return { proj: 0, floor: 0, ceil: 0 };
  }
  const hit = projections?.[playerId];
  if (hit && hit.proj > 0) {
    return { proj: hit.proj, floor: hit.floor, ceil: hit.ceil, opponent: hit.opponent };
  }
  const base = baselineProjection(player);
  return {
    proj: base,
    floor: Number((base * 0.58).toFixed(1)),
    ceil: Number((base * 1.52).toFixed(1)),
  };
}

function statusOf(p: SleeperPlayer | undefined, isBye: boolean): LineupSlot["status"] {
  if (isBye) return "BYE";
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
 * Pure deterministic transformer converting raw Sleeper + FantasyCalc + nflverse payloads
 * into a cited EngineSnapshot. Fully offline-testable without hitting the network.
 */
export function buildSnapshotFromSleeperData(input: {
  ownerHandle: string;
  season: number;
  week: number;
  stamp: string;
  players: Record<string, SleeperPlayer>;
  trending: SleeperTrendingItem[];
  trendingDrops?: SleeperTrendingItem[];
  schedule?: Record<string, TeamGameContext>;
  snapPcts?: Record<string, number>;
  strategy?: StrategyFile;
  bundles: SleeperLeagueSyncBundle[];
}): EngineSnapshot {
  const {
    ownerHandle,
    season,
    week,
    stamp,
    players,
    trending,
    trendingDrops = [],
    schedule,
    snapPcts,
    strategy,
    bundles,
  } = input;
  const cite = (file: string, path: string) => `[${file}#${path}@${stamp}]`;
  const leagues: LeagueOdds[] = [];
  const openActions: RunbookAction[] = [];
  const laterActions: RunbookAction[] = [];
  const trades: EngineSnapshot["trades"] = {};
  const waivers: EngineSnapshot["waivers"] = {};
  const market: EngineSnapshot["market"] = {};
  const rivals: RivalDossier[] = [];

  const hasSchedule = Boolean(schedule && Object.keys(schedule).length > 0);
  const addsById = new Map(trending.map((t) => [t.player_id, t.count]));
  const dropsById = new Map(trendingDrops.map((t) => [t.player_id, t.count]));

  for (const bundle of bundles) {
    const {
      config,
      users,
      rosters,
      matchups,
      transactions = [],
      tradedPicks = [],
      projections,
      marketValues,
    } = bundle;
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

    const isTeamOnBye = (teamRaw: string | null | undefined): boolean => {
      if (!hasSchedule) return false;
      const t = normalizeTeam(teamRaw);
      return t !== "FA" && !schedule![t];
    };

    const toSlot = (slot: string, id: string, idx: number): LineupSlot => {
      const p = players[id];
      const team = normalizeTeam(p?.team);
      const bye = isTeamOnBye(team);
      const game = schedule?.[team];
      const resolved = resolveProjection(id, p, projections, bye);
      const name = p?.full_name || `${p?.first_name || ""} ${p?.last_name || ""}`.trim() || id;
      const pos = (p?.position || "FLEX").toUpperCase();
      const snapPct = snapPcts?.[normalizePlayerKey(name, pos)];
      return {
        slot,
        player: name,
        pos,
        team,
        opp: bye ? "BYE" : game?.opponent || (resolved.opponent ? `vs ${resolved.opponent}` : "Scheduled"),
        proj: resolved.proj,
        floor: resolved.floor,
        ceil: resolved.ceil,
        vegasTotal: bye ? 0 : game?.vegasTotal ?? 45.5,
        spread: bye ? 0 : game?.spread ?? 0,
        status: statusOf(p, bye),
        kickoff: bye ? "BYE" : game?.kickoff ?? "Sun",
        ...(snapPct !== undefined ? { snapPct } : {}),
        cite: cite("sleeper-sync.json", `${config.key}.slot[${idx}]`),
      };
    };

    const setIds = (myMatch?.starters || myRoster.starters || []).filter((id) => id && id !== "0");
    const startersSet = setIds.map((id, i) => toSlot(config.rosterSlots[i] || "FLEX", id, i));

    const allMyIds = (myRoster.players || []).filter(Boolean);
    const pool = allMyIds.map((id) => {
      const p = players[id] || { player_id: id, full_name: id, position: "WR", team: "FA" };
      const bye = isTeamOnBye(p.team);
      return {
        id,
        player: p,
        proj: resolveProjection(id, p, projections, bye).proj,
      };
    });
    const { picked, bench } = optimizeSlots(config.rosterSlots, pool);
    const startersOpt = picked.map((x, i) => toSlot(x.slot, x.id, i));
    const benchSlots = bench.map((x, i) => toSlot("BN", x.id, i));

    const oppIds = (oppMatch?.starters || oppRoster?.starters || []).filter((id) => id && id !== "0");
    const toSim = (id: string, pos: string, teamRaw: string | null | undefined, proj: number): SimPlayer => {
      const team = normalizeTeam(teamRaw);
      return {
        id,
        pos,
        team,
        gameKey: schedule?.[team]?.gameKey,
        proj,
      };
    };

    const oppSim: SimPlayer[] = oppIds.map((id) => {
      const p = players[id];
      const bye = isTeamOnBye(p?.team);
      return toSim(id, p?.position || "WR", p?.team || "OPP", resolveProjection(id, p, projections, bye).proj);
    });
    const setSim: SimPlayer[] = startersSet.map((s) => toSim(s.player, s.pos, s.team, s.proj));
    const optSim: SimPlayer[] = startersOpt.map((s) => toSim(s.player, s.pos, s.team, s.proj));

    const simSet = simulateMatchup(setSim, oppSim, { iters: 2000, seed: season * 100 + week });
    const simOpt = simulateMatchup(optSim, oppSim, { iters: 2000, seed: season * 100 + week });

    const setTotal = startersSet.reduce((a, b) => a + b.proj, 0);
    const optTotal = startersOpt.reduce((a, b) => a + b.proj, 0);
    const oppTotal = oppSim.reduce((a, b) => a + b.proj, 0);

    // Emit concrete P0/P1 swap when optimal lineup improves over current set (or starter is OUT/BYE)
    const setNames = new Set(startersSet.map((s) => s.player));
    const optNames = new Set(startersOpt.map((s) => s.player));
    const added = startersOpt.filter((s) => !setNames.has(s.player));
    const removed = startersSet.filter((s) => !optNames.has(s.player));
    const inactiveSetStarters = startersSet.filter((r) => r.status === "OUT" || r.status === "D" || r.status === "BYE");
    const hasInactive = removed.some((r) => r.status === "OUT" || r.status === "D" || r.status === "BYE");
    if (added.length && (optTotal - setTotal >= 1.5 || hasInactive)) {
      const gain = Number((optTotal - setTotal).toFixed(1));
      const dWin = Math.round((simOpt.winProb - simSet.winProb) * 1000) / 10;
      openActions.push({
        id: `${config.key}-swap-w${week}`,
        pri: hasInactive ? 0 : 1,
        league: config.key,
        kind: "lineup",
        title: `Start ${added.map((a) => a.player).join(", ")} over ${removed.map((r) => r.player).join(", ") || "empty slot"}`,
        why: `Lifts projected lineup by +${gain} pts (${dWin >= 0 ? "+" : ""}${dWin}% simulated win probability via 4-factor copula).`,
        lock: { display: `Wk ${week} kickoff`, iso: stamp },
        impact: {
          raw: gain,
          display: `+${gain} pts (${dWin >= 0 ? "+" : ""}${dWin}% win)`,
          cite: cite("runbook.json", `${config.key}.swap`),
        },
      });
    } else if (inactiveSetStarters.length > 0) {
      openActions.push({
        id: `${config.key}-inactive-w${week}`,
        pri: 0,
        league: config.key,
        kind: "lineup",
        title: `Replace inactive starter${inactiveSetStarters.length > 1 ? "s" : ""}: ${inactiveSetStarters.map((s) => `${s.player} (${s.status})`).join(", ")}`,
        why: "Started player projects 0 pts with no healthy bench replacement at slot — check waivers before kickoff.",
        lock: { display: `Wk ${week} kickoff`, iso: stamp },
        impact: {
          raw: 0,
          display: "0.0 pts active slot risk",
          cite: cite("runbook.json", `${config.key}.inactive`),
        },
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

    // Build structured assets across every roster for rival profiling, trade packages, and market arbitrage
    const rosterInputs = rosters.map((r) => {
      const u = r.owner_id ? userById.get(r.owner_id) : undefined;
      const mgr = u?.metadata?.team_name || u?.display_name || `Roster ${r.roster_id}`;
      const left = Math.max(0, config.faabBudget - (r.settings?.waiver_budget_used ?? 0));
      const starterIdSet = new Set((r.starters || []).filter((id) => id && id !== "0"));
      const rawAssets: RosterAsset[] = (r.players || []).filter(Boolean).map((id) => {
        const p = players[id];
        const name = p?.full_name || `${p?.first_name || ""} ${p?.last_name || ""}`.trim() || id;
        const pos = (p?.position || "FLEX").toUpperCase();
        const team = normalizeTeam(p?.team);
        // Use non-bye season projection baseline for trade/market evaluation so bye-week players aren't valued at 0
        const proj = resolveProjection(id, p, projections, false).proj;
        const mv = lookupMarketValue(id, name, pos, proj, marketValues);
        return {
          id,
          name,
          pos,
          team,
          proj,
          marketVal: mv.value,
          starterRankAtPos: 1,
          isStarter: starterIdSet.has(id),
        };
      });

      // Rank each asset within its position on this roster
      const byPos = new Map<string, RosterAsset[]>();
      for (const a of rawAssets) {
        const list = byPos.get(a.pos) ?? [];
        list.push(a);
        byPos.set(a.pos, list);
      }
      for (const list of byPos.values()) {
        list.sort((a, b) => b.proj - a.proj);
        list.forEach((a, i) => {
          a.starterRankAtPos = i + 1;
        });
      }

      return {
        rosterId: r.roster_id,
        manager: mgr,
        record: `${r.settings?.wins ?? 0}-${r.settings?.losses ?? 0}`,
        faabLeft: left,
        assets: rawAssets,
      };
    });

    const { myAnalyzed, rivalsAnalyzed, dossiers } = analyzeLeagueRosters({
      config,
      myRosterId: myRoster.roster_id,
      rosters: rosterInputs,
      transactions,
      tradedPicks,
      cite,
    });
    rivals.push(...dossiers);

    // Deterministic Trade Package Generator
    const deadlinePassed = config.tradeDeadlineWeek !== null && week > config.tradeDeadlineWeek;
    const leagueStrategy = strategy?.leagues[config.key];
    const acceptanceCap = strategy?.gmStyle.acceptanceDisplayCap ?? 0.42;
    const packages = generateTradePackages({
      config,
      myRoster: myAnalyzed,
      rivals: rivalsAnalyzed,
      strategy: leagueStrategy,
      acceptanceCap,
      deadlinePassed,
      cite,
    });
    trades[config.key] = {
      league: config.key,
      name: config.name,
      deadlinePassed,
      packages,
    };

    if (packages[0]) {
      const topTrade = packages[0];
      laterActions.push({
        id: `${config.key}-trade-1-w${week}`,
        pri: 2,
        league: config.key,
        kind: "trade",
        title: `Pitch ${topTrade.with}: send ${topTrade.give.join(" + ")} for ${topTrade.get.join(" + ")}`,
        why: topTrade.why,
        lock: { display: config.tradeDeadlineWeek ? `Deadline Wk ${config.tradeDeadlineWeek}` : "Open window", iso: stamp },
        impact: topTrade.dTitle,
        copy: topTrade.pitch,
      });
    }

    // Trending Free-Agent Waivers (combine Sleeper trending adds + panic drops) sized via FPSBA FAAB optimizer
    const rosteredIds = new Set(rosters.flatMap((r) => r.players || []));
    const myFaabLeft = Math.max(0, config.faabBudget - (myRoster.settings?.waiver_budget_used ?? 0));
    const rivalBudgets = rivalsAnalyzed.map((rv) => ({
      budget: rv.faabLeft,
      needsPos: rv.needs.length > 0,
    }));
    const worstBench = benchSlots[benchSlots.length - 1]?.player || "Lowest bench slot";

    const freeMap = new Map<string, { id: string; adds: number; drops: number; proj: number }>();
    for (const t of trending) {
      if (rosteredIds.has(t.player_id) || !players[t.player_id]) continue;
      const p = players[t.player_id]!;
      freeMap.set(t.player_id, {
        id: t.player_id,
        adds: t.count,
        drops: dropsById.get(t.player_id) ?? 0,
        proj: resolveProjection(t.player_id, p, projections, false).proj,
      });
    }
    for (const d of trendingDrops) {
      if (rosteredIds.has(d.player_id) || !players[d.player_id]) continue;
      const p = players[d.player_id]!;
      const proj = resolveProjection(d.player_id, p, projections, false).proj;
      if (proj < 8.5) continue; // only worthwhile panic-drop stashes
      const existing = freeMap.get(d.player_id);
      if (existing) existing.drops = d.count;
      else freeMap.set(d.player_id, { id: d.player_id, adds: addsById.get(d.player_id) ?? 0, drops: d.count, proj });
    }

    const freeTargets = [...freeMap.values()]
      .sort((a, b) => b.proj * 120 + b.adds + b.drops * 0.4 - (a.proj * 120 + a.adds + a.drops * 0.4))
      .slice(0, 6);

    const leagueWaivers: WaiverTarget[] = freeTargets.map((item, idx) => {
      const p = players[item.id]!;
      const dTitle = Number(Math.max(0.004, Math.min(0.038, (item.proj - 6.5) * 0.0028)).toFixed(3));
      const bidRes = optimizeFaabBid({
        myBudget: myFaabLeft,
        deltaTitle: dTitle,
        trending24h: Math.max(item.adds, Math.round(item.drops * 0.35)),
        weeksLeft: Math.max(1, 17 - week),
        rivals: rivalBudgets,
      });
      const signalNote =
        item.adds > 0 && item.drops > 500
          ? `+${item.adds.toLocaleString()} adds / ${item.drops.toLocaleString()} panic drops (24h)`
          : item.drops > 500 && item.adds === 0
            ? `Panic-drop stash (${item.drops.toLocaleString()} Sleeper drops, 24h)`
            : `+${item.adds.toLocaleString()} Sleeper adds (24h)`;
      return {
        rank: idx + 1,
        player: p.full_name || item.id,
        pos: (p.position || "FLEX").toUpperCase(),
        team: normalizeTeam(p.team),
        drop: worstBench,
        proj: item.proj,
        bid: bidRes.bid,
        winBidProb: Number(bidRes.winProb.toFixed(2)),
        dTitle: {
          raw: dTitle,
          display: `+${(dTitle * 100).toFixed(1)}% title`,
          cite: cite("waivers.json", `${config.key}[${idx}]`),
        },
        why: `${signalNote}. ${bidRes.focalNote}.`,
      };
    });
    waivers[config.key] = leagueWaivers;

    if (leagueWaivers[0] && leagueWaivers[0].proj >= 9.0) {
      const topW = leagueWaivers[0];
      laterActions.push({
        id: `${config.key}-waiver-1-w${week}`,
        pri: 2,
        league: config.key,
        kind: "waiver",
        title: `Bid $${topW.bid} FAAB on ${topW.player} (drop ${topW.drop})`,
        why: topW.why,
        lock: { display: `Wk ${week} waivers`, iso: stamp },
        impact: topW.dTitle,
      });
    }

    // Real Market Arbitrage (my roster + top free agents vs FantasyCalc consensus & trending drops/adds)
    const marketCandidateIds = new Set<string>([
      ...(myRoster.players || []).filter(Boolean),
      ...freeTargets.map((f) => f.id),
    ]);
    const marketCandidates = [...marketCandidateIds]
      .filter((id) => Boolean(players[id]))
      .map((id) => {
        const p = players[id]!;
        const name = p.full_name || `${p.first_name || ""} ${p.last_name || ""}`.trim() || id;
        const pos = (p.position || "FLEX").toUpperCase();
        const proj = resolveProjection(id, p, projections, false).proj;
        const mv = lookupMarketValue(id, name, pos, proj, marketValues);
        return {
          id,
          name,
          pos,
          team: normalizeTeam(p.team),
          proj,
          marketVal: mv.value,
          hasExternalMarket: mv.hasExternal,
          trend30Day: mv.entry?.trend30Day ?? 0,
          trendingDrops24h: dropsById.get(id) ?? 0,
          trendingAdds24h: addsById.get(id) ?? 0,
        };
      });

    market[config.key] = buildMarketArbitrage({ config, candidates: marketCandidates, cite });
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
      later: laterActions,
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

export async function syncSleeper(
  dir = DATA_DIR,
  options: { skipFeeds?: boolean } = {},
): Promise<EngineSnapshot> {
  const cfg = loadLeagues();
  const strategy = loadStrategy();
  const cacheDir = resolve(dir, "cache");
  const state = await fetchJson<{ season: string; week: number }>(`${SLEEPER_BASE}/state/nfl`);
  const week = Number(state.week || cfg.week || 1);
  const season = Number(state.season || cfg.season || 2026);

  const [players, trending, trendingDrops, schedule, snapPcts] = await Promise.all([
    loadCachedPlayers(cacheDir),
    fetchJson<SleeperTrendingItem[]>(
      `${SLEEPER_BASE}/players/nfl/trending/add?lookback_hours=24&limit=100`,
    ),
    fetchJsonOptional<SleeperTrendingItem[]>(
      `${SLEEPER_BASE}/players/nfl/trending/drop?lookback_hours=24&limit=100`,
      [],
    ),
    options.skipFeeds ? Promise.resolve({}) : fetchNflverseSchedule(season, week, cacheDir),
    options.skipFeeds ? Promise.resolve({}) : fetchNflverseSnaps(season, week, cacheDir),
  ]);

  const bundles: SleeperLeagueSyncBundle[] = [];
  for (const lg of cfg.leagues) {
    if (lg.platform !== "sleeper" || /^0+1?$|^0+2$/.test(lg.leagueId)) continue;
    const scoring = parseScoringProfile(lg);
    const txWeeks = Array.from({ length: Math.min(18, Math.max(1, week)) }, (_, i) => i + 1);

    const [users, rosters, matchups, tradedPicks, txPages, projections, marketValues] = await Promise.all([
      fetchJson<SleeperUser[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/users`),
      fetchJson<SleeperRoster[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/rosters`),
      fetchJson<SleeperMatchup[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/matchups/${week}`),
      fetchJsonOptional<SleeperTradedPick[]>(`${SLEEPER_BASE}/league/${lg.leagueId}/traded_picks`, []),
      Promise.all(
        txWeeks.map((w) =>
          fetchJsonOptional<SleeperTransaction[]>(
            `${SLEEPER_BASE}/league/${lg.leagueId}/transactions/${w}`,
            [],
          ),
        ),
      ),
      options.skipFeeds
        ? Promise.resolve({})
        : fetchSleeperProjections(season, week, cacheDir, scoring),
      options.skipFeeds
        ? Promise.resolve({ bySleeperId: {}, byNamePos: {} })
        : fetchFantasyCalcValues(lg, cacheDir),
    ]);

    bundles.push({
      config: lg,
      users,
      rosters,
      matchups,
      transactions: txPages.flat(),
      tradedPicks,
      projections,
      marketValues,
    });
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
    trendingDrops,
    schedule,
    snapPcts,
    strategy,
    bundles,
  });

  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "snapshot.json"), JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}
