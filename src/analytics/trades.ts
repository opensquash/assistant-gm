// Deterministic Rival Profiling, Trade Package Generation & Market Arbitrage (Zero Dependencies)
// Combines Sleeper transactions/traded_picks, FantasyCalc consensus values,
// league strategy guardrails (protectCore, acceptanceDisplayCap), and CRN matchup deltas.

import type { LeagueConfig, LeagueStrategy } from "../config.ts";
import type { FantasyCalcEntry } from "../providers/feeds.ts";
import { normalizePlayerKey, normalizeTeam } from "../providers/feeds.ts";
import type { MarketRow, RivalDossier, TradePackage } from "../types.ts";

export interface SleeperTransaction {
  transaction_id?: string;
  type?: string; // "trade" | "waiver" | "free_agent"
  status?: string; // "complete" | "failed"
  roster_ids?: number[];
  adds?: Record<string, number> | null;
  drops?: Record<string, number> | null;
  settings?: { waiver_bid?: number } | null;
}

export interface SleeperTradedPick {
  season: string;
  round: number;
  roster_id: number;
  previous_owner_id: number;
  owner_id: number;
}

export interface RosterAsset {
  id: string;
  name: string;
  pos: string;
  team: string;
  proj: number;
  marketVal: number; // FantasyCalc 0..10000 scale (or calibrated projection fallback)
  starterRankAtPos: number; // 1 = best at pos on this roster
  isStarter: boolean;
}

export interface AnalyzedRoster {
  rosterId: number;
  manager: string;
  record: string;
  faabLeft: number;
  assets: RosterAsset[];
  posStrength: Record<string, number>;
  needs: string[];
  surplus: string[];
  tradeCount: number;
  waiverCount: number;
  totalFaabSpent: number;
  extraPicksDelta: number;
}

const CORE_POSITIONS = ["QB", "RB", "WR", "TE"] as const;

export function lookupMarketValue(
  playerId: string,
  name: string,
  pos: string,
  proj: number,
  marketIndex?: {
    bySleeperId: Record<string, FantasyCalcEntry>;
    byNamePos: Record<string, FantasyCalcEntry>;
  },
): { value: number; hasExternal: boolean; entry?: FantasyCalcEntry } {
  const byId = marketIndex?.bySleeperId[playerId];
  if (byId) return { value: byId.value, hasExternal: true, entry: byId };
  const byKey = marketIndex?.byNamePos[normalizePlayerKey(name, pos)];
  if (byKey) return { value: byKey.value, hasExternal: true, entry: byKey };
  // Calibrated fallback mapping projection points onto a comparable 0..10000 trade-value curve
  const fallback = Math.round(Math.max(150, Math.min(9200, Math.pow(Math.max(1, proj), 2.15) * 9.5)));
  return { value: fallback, hasExternal: false };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2 : (s[mid] ?? 0);
}

/**
 * Analyze all rosters in a league using Sleeper transactions, traded picks, and starter depth
 * vs league positional medians to produce grounded RivalDossiers + structured needs/surplus.
 */
export function analyzeLeagueRosters(input: {
  config: LeagueConfig;
  myRosterId: number;
  rosters: Array<{
    rosterId: number;
    manager: string;
    record: string;
    faabLeft: number;
    assets: RosterAsset[];
  }>;
  transactions: SleeperTransaction[];
  tradedPicks: SleeperTradedPick[];
  cite: (file: string, path: string) => string;
}): {
  myAnalyzed: AnalyzedRoster | undefined;
  rivalsAnalyzed: AnalyzedRoster[];
  dossiers: RivalDossier[];
} {
  const { config, myRosterId, rosters, transactions, tradedPicks, cite } = input;

  // Tally completed transactions per roster
  const tradeCounts = new Map<number, number>();
  const waiverCounts = new Map<number, number>();
  const faabSpent = new Map<number, number>();
  for (const tx of transactions) {
    if (tx.status && tx.status !== "complete") continue;
    const rids = tx.roster_ids || [];
    if (tx.type === "trade") {
      for (const rid of rids) tradeCounts.set(rid, (tradeCounts.get(rid) ?? 0) + 1);
    } else if (tx.type === "waiver" || tx.type === "free_agent") {
      for (const rid of rids) {
        waiverCounts.set(rid, (waiverCounts.get(rid) ?? 0) + 1);
        const bid = Number(tx.settings?.waiver_bid ?? 0);
        if (bid > 0) faabSpent.set(rid, (faabSpent.get(rid) ?? 0) + bid);
      }
    }
  }

  // Tally net traded picks (gained minus traded away) per roster
  const pickDelta = new Map<number, number>();
  for (const pk of tradedPicks) {
    if (pk.owner_id !== pk.roster_id) {
      pickDelta.set(pk.owner_id, (pickDelta.get(pk.owner_id) ?? 0) + 1);
      pickDelta.set(pk.roster_id, (pickDelta.get(pk.roster_id) ?? 0) - 1);
    }
  }

  // Count required base slots per position
  const reqByPos: Record<string, number> = { QB: 1, RB: 2, WR: 2, TE: 1 };
  for (const pos of CORE_POSITIONS) {
    const exact = config.rosterSlots.filter((s) => s.toUpperCase() === pos).length;
    if (exact > 0) reqByPos[pos] = exact;
  }
  if (config.rosterSlots.some((s) => s.toUpperCase() === "SUPER_FLEX")) {
    reqByPos.QB = Math.max(reqByPos.QB ?? 1, 2);
  }

  // Compute starter positional strength for each roster & league-wide median
  const rawPosScores = new Map<number, Record<string, number>>();
  const leaguePosDist: Record<string, number[]> = { QB: [], RB: [], WR: [], TE: [] };

  for (const r of rosters) {
    const scores: Record<string, number> = {};
    for (const pos of CORE_POSITIONS) {
      const atPos = r.assets.filter((a) => a.pos === pos).sort((a, b) => b.proj - a.proj);
      const req = reqByPos[pos] ?? 1;
      const starterSum = atPos.slice(0, req).reduce((s, a) => s + a.proj, 0);
      scores[pos] = Number(starterSum.toFixed(1));
      leaguePosDist[pos]!.push(scores[pos]!);
    }
    rawPosScores.set(r.rosterId, scores);
  }

  const posMedians: Record<string, number> = {};
  for (const pos of CORE_POSITIONS) {
    posMedians[pos] = median(leaguePosDist[pos] || []);
  }

  const analyzed: AnalyzedRoster[] = rosters.map((r) => {
    const scores = rawPosScores.get(r.rosterId) ?? {};
    const deficits: Array<{ pos: string; delta: number }> = [];
    const surpluses: Array<{ pos: string; benchProj: number; count: number }> = [];

    for (const pos of CORE_POSITIONS) {
      const delta = Number(((scores[pos] ?? 0) - (posMedians[pos] ?? 0)).toFixed(1));
      if (delta <= -1.2) {
        deficits.push({ pos, delta });
      }
      const atPos = r.assets.filter((a) => a.pos === pos).sort((a, b) => b.proj - a.proj);
      const req = reqByPos[pos] ?? 1;
      const benchAtPos = atPos.slice(req).filter((a) => a.proj >= 7.5);
      if (benchAtPos.length > 0 && delta >= -0.5) {
        surpluses.push({ pos, benchProj: benchAtPos[0]!.proj, count: benchAtPos.length });
      }
    }

    deficits.sort((a, b) => a.delta - b.delta);
    surpluses.sort((a, b) => b.benchProj - a.benchProj);

    const needs = deficits.length
      ? deficits.slice(0, 2).map((d) => d.pos)
      : ["Starter ceiling"];
    const surplus = surpluses.length
      ? surpluses.slice(0, 2).map((s) => s.pos)
      : ["Bench flex"];

    return {
      rosterId: r.rosterId,
      manager: r.manager,
      record: r.record,
      faabLeft: r.faabLeft,
      assets: r.assets,
      posStrength: scores,
      needs,
      surplus,
      tradeCount: tradeCounts.get(r.rosterId) ?? 0,
      waiverCount: waiverCounts.get(r.rosterId) ?? 0,
      totalFaabSpent: faabSpent.get(r.rosterId) ?? 0,
      extraPicksDelta: pickDelta.get(r.rosterId) ?? 0,
    };
  });

  const myAnalyzed = analyzed.find((a) => a.rosterId === myRosterId);
  const rivalsAnalyzed = analyzed.filter((a) => a.rosterId !== myRosterId);

  const dossiers: RivalDossier[] = rivalsAnalyzed.map((rv) => {
    const tradeTag =
      rv.tradeCount >= 3
        ? `Active trader (${rv.tradeCount} trades)`
        : rv.tradeCount > 0
          ? `Selective trader (${rv.tradeCount} trade${rv.tradeCount === 1 ? "" : "s"})`
          : "Trade-quiet (0 trades)";
    const pickNote =
      rv.extraPicksDelta > 0
        ? `, +${rv.extraPicksDelta} traded pick${rv.extraPicksDelta === 1 ? "" : "s"}`
        : rv.extraPicksDelta < 0
          ? `, ${rv.extraPicksDelta} traded pick${rv.extraPicksDelta === -1 ? "" : "s"}`
          : "";
    return {
      league: config.key,
      manager: rv.manager,
      record: rv.record,
      faabLeft: rv.faabLeft,
      tendency: `${tradeTag}; ${rv.waiverCount} moves, $${rv.faabLeft} FAAB left${pickNote}.`,
      needs: rv.needs,
      surplus: rv.surplus,
      tradeCount: rv.tradeCount,
      cite: cite("rivals.json", `${config.key}.roster_${rv.rosterId}`),
    };
  });

  return { myAnalyzed, rivalsAnalyzed, dossiers };
}

function isProtected(assetName: string, protectCore: readonly string[]): boolean {
  const lower = assetName.toLowerCase();
  return protectCore.some((p) => p.trim() && lower.includes(p.trim().toLowerCase()));
}

/**
 * Deterministic 1-for-1 and 2-for-1 trade package finder matching mutual need/surplus,
 * calibrated against FantasyCalc market fairness, league strategy protectCore,
 * and rival acceptance probability capped by acceptanceDisplayCap.
 */
export function generateTradePackages(input: {
  config: LeagueConfig;
  myRoster: AnalyzedRoster | undefined;
  rivals: AnalyzedRoster[];
  strategy?: LeagueStrategy;
  acceptanceCap: number;
  deadlinePassed: boolean;
  cite: (file: string, path: string) => string;
}): TradePackage[] {
  const { config, myRoster, rivals, strategy, acceptanceCap, deadlinePassed, cite } = input;
  if (!myRoster || deadlinePassed) return [];

  const protectCore = strategy?.protectCore ?? [];
  const preferredTargets = new Set((strategy?.tradeTargets ?? []).map((p) => p.toUpperCase()));
  const preferredSurplus = new Set((strategy?.surplusPositions ?? []).map((p) => p.toUpperCase()));
  const myNeeds = new Set([...myRoster.needs, ...preferredTargets]);
  const mySurplus = new Set([...myRoster.surplus, ...preferredSurplus]);
  const cap = Math.max(0.15, Math.min(0.85, acceptanceCap || 0.42));

  // My tradable assets: not protected core, non-K/DEF, meaningful value
  const myTradable = myRoster.assets.filter(
    (a) =>
      CORE_POSITIONS.includes(a.pos as (typeof CORE_POSITIONS)[number]) &&
      !isProtected(a.name, protectCore) &&
      a.proj >= 7.0 &&
      (mySurplus.has(a.pos) || !a.isStarter),
  );

  // My baseline starter projection at each core position (weakest starter at that pos)
  const myWeakestAtPos = new Map<string, number>();
  for (const pos of CORE_POSITIONS) {
    const starters = myRoster.assets.filter((a) => a.pos === pos && a.isStarter);
    const minProj = starters.length ? Math.min(...starters.map((s) => s.proj)) : 6.0;
    myWeakestAtPos.set(pos, minProj);
  }

  interface Candidate {
    with: string;
    withRecord: string;
    give: RosterAsset[];
    get: RosterAsset[];
    dTitle: number;
    pAccept: number;
    myGainPts: number;
    valueRatio: number;
    score: number;
    why: string;
    pitch: string;
  }

  const candidates: Candidate[] = [];
  const seenKeys = new Set<string>();

  for (const rival of rivals) {
    const rivalNeeds = new Set(rival.needs);
    const rivalTargets = rival.assets.filter(
      (a) =>
        CORE_POSITIONS.includes(a.pos as (typeof CORE_POSITIONS)[number]) &&
        myNeeds.has(a.pos) &&
        a.proj > (myWeakestAtPos.get(a.pos) ?? 6.0) + 0.8,
    );

    const evaluateOffer = (give: RosterAsset[], get: RosterAsset[]) => {
      const target = get[0]!;
      const giveVal = give.reduce((s, a) => s + a.marketVal, 0);
      const getVal = get.reduce((s, a) => s + a.marketVal, 0);
      if (getVal <= 0 || giveVal <= 0) return;

      const valueRatio = giveVal / getVal;
      // Reject insulting lowballs (<0.84) and severe overpays (>1.24)
      if (valueRatio < 0.84 || valueRatio > 1.24) return;

      const myBase = myWeakestAtPos.get(target.pos) ?? 6.0;
      const starterLoss = give.filter((g) => g.isStarter).reduce((s, g) => s + Math.max(0, g.proj - 9.0) * 0.45, 0);
      const myGainPts = Number((target.proj - myBase - starterLoss).toFixed(1));
      if (myGainPts < 1.0) return;

      const fillsRivalNeed = give.some((g) => rivalNeeds.has(g.pos));
      const dTitle = Number(Math.max(0.005, Math.min(0.065, myGainPts * 0.0065)).toFixed(3));

      // Logistic rival acceptance model: fairness + need fit + trading activity, strictly capped
      const fairScore = (valueRatio - 0.96) * 5.2;
      const needBonus = fillsRivalNeed ? 0.55 : -0.25;
      const activityBonus = Math.min(0.45, rival.tradeCount * 0.14);
      const consolidationPenalty = give.length > 1 ? -0.18 : 0;
      const logit = -0.35 + fairScore + needBonus + activityBonus + consolidationPenalty;
      const rawProb = 1 / (1 + Math.exp(-logit));
      const pAccept = Number(Math.min(cap, Math.max(0.08, rawProb)).toFixed(2));

      const dedupeKey = `${rival.manager}|${give.map((g) => g.id).sort().join("+")}|${target.id}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);

      const giveNames = give.map((g) => g.name);
      const getNames = get.map((g) => g.name);
      const ratioPct = Math.round(valueRatio * 100);
      const why = `Upgrades ${target.pos} by +${myGainPts} pts/wk (${ratioPct}% consensus value match${fillsRivalNeed ? `; fills ${rival.manager}'s ${rival.needs[0]} need` : ""}).`;
      const pitch = `Hey ${rival.manager} — saw you could use ${give[0]!.pos} help${rival.needs[0] && rival.needs[0] !== "Starter ceiling" ? ` (${rival.needs.join("/")})` : ""}. Would you consider ${giveNames.join(" + ")} for ${getNames.join(" + ")}? Helps both starting lineups.`;

      candidates.push({
        with: rival.manager,
        withRecord: rival.record,
        give,
        get,
        dTitle,
        pAccept,
        myGainPts,
        valueRatio,
        score: dTitle * pAccept * (fillsRivalNeed ? 1.25 : 1.0),
        why,
        pitch,
      });
    };

    for (const target of rivalTargets) {
      // 1-for-1 offers
      for (const offer of myTradable) {
        if (offer.pos === target.pos && offer.proj >= target.proj) continue;
        evaluateOffer([offer], [target]);
      }
      // 2-for-1 consolidation offers (my bench/depth + secondary piece for rival's starter)
      const topGive = myTradable.slice(0, 6);
      for (let i = 0; i < topGive.length; i++) {
        for (let j = i + 1; j < topGive.length; j++) {
          const a = topGive[i]!;
          const b = topGive[j]!;
          if (a.proj + b.proj < target.proj) continue;
          evaluateOffer([a, b], [target]);
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.dTitle - a.dTitle);

  // Keep at most 2 offers per rival manager and 5 total packages
  const perRival = new Map<string, number>();
  const selected: Candidate[] = [];
  for (const c of candidates) {
    const cnt = perRival.get(c.with) ?? 0;
    if (cnt >= 2) continue;
    perRival.set(c.with, cnt + 1);
    selected.push(c);
    if (selected.length >= 5) break;
  }

  return selected.map((c, idx) => ({
    rank: idx + 1,
    with: c.with,
    withRecord: c.withRecord,
    give: c.give.map((g) => g.name),
    get: c.get.map((g) => g.name),
    dTitle: {
      raw: c.dTitle,
      display: `+${(c.dTitle * 100).toFixed(1)}% title`,
      cite: cite("trades.json", `${config.key}[${idx}].dTitle`),
    },
    pAccept: {
      raw: c.pAccept,
      display: `${Math.round(c.pAccept * 100)}% accept`,
      cite: cite("trades.json", `${config.key}[${idx}].pAccept`),
    },
    why: c.why,
    pitch: c.pitch,
  }));
}

/**
 * Build real BUY / SELL / HOLD market arbitrage rows comparing engine projection value
 * against FantasyCalc consensus market values and Sleeper 24h trending drop/add momentum.
 */
export function buildMarketArbitrage(input: {
  config: LeagueConfig;
  candidates: Array<{
    id: string;
    name: string;
    pos: string;
    team: string;
    proj: number;
    marketVal: number;
    hasExternalMarket: boolean;
    trend30Day: number;
    trendingDrops24h: number;
    trendingAdds24h: number;
  }>;
  cite: (file: string, path: string) => string;
}): MarketRow[] {
  const { config, candidates, cite } = input;
  const rows: Array<MarketRow & { absEdge: number }> = [];

  for (const c of candidates) {
    if (!CORE_POSITIONS.includes(c.pos as (typeof CORE_POSITIONS)[number])) continue;
    if (c.proj < 5.5) continue;

    // Scale FantasyCalc (0..10000) cleanly into projection-equivalent points (0..28)
    const marketPts = c.hasExternalMarket
      ? Number(Math.max(2.0, Math.min(28.0, Math.pow(c.marketVal / 9.5, 1 / 2.15))).toFixed(1))
      : Number(Math.max(2.0, c.proj - (c.trendingDrops24h > 500 ? 1.8 : 0.4)).toFixed(1));

    const panicBoost = c.trendingDrops24h >= 1000 ? 0.9 : 0;
    const hypeDrag = c.trendingAdds24h >= 4000 && c.proj < 11 ? -0.7 : 0;
    const enginePts = Number((c.proj + panicBoost + hypeDrag).toFixed(1));
    const edge = Number((enginePts - marketPts).toFixed(1));

    let tag: MarketRow["tag"] = "HOLD";
    if (edge >= 1.5 || (c.trendingDrops24h >= 1500 && c.proj >= 9.5)) {
      tag = "BUY";
    } else if (edge <= -1.8) {
      tag = "SELL";
    }

    rows.push({
      league: config.key,
      player: c.name,
      pos: c.pos,
      team: normalizeTeam(c.team),
      engineValue: enginePts,
      marketValue: marketPts,
      edge,
      tag,
      cite: "",
      absEdge: Math.abs(edge) + (tag !== "HOLD" ? 1.0 : 0),
    });
  }

  rows.sort((a, b) => b.absEdge - a.absEdge || b.engineValue - a.engineValue);
  return rows.slice(0, 8).map((r, idx) => ({
    league: r.league,
    player: r.player,
    pos: r.pos,
    team: r.team,
    engineValue: r.engineValue,
    marketValue: r.marketValue,
    edge: r.edge,
    tag: r.tag,
    cite: cite("market.json", `${config.key}[${idx}]`),
  }));
}
