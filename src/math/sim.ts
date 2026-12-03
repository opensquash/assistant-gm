// Deterministic Quantitative Fantasy Math Primitives (Zero Dependencies)
// - Seeded Mulberry32 PRNG (Common Random Numbers across lineup/trade comparisons)
// - Mean-preserving zero-inflated Log-Normal marginals (eliminates truncated-normal bias)
// - 4-factor latent copula (game shootout, team passing, team rushing/script, idiosyncratic)
// - Power-method betting odds de-vigging (Clarke, Kovalchik & Ingram 2017)
// - First-price sealed-bid FAAB auction optimizer with rival budget caps & anti-focal-point bumps

export interface SimPlayer {
  id: string;
  pos: string;
  team: string;
  gameKey?: string;
  proj: number;
  cv?: number;
}

export interface MatchupSimResult {
  winProb: number;
  myMean: number;
  myP10: number;
  myP90: number;
  oppMean: number;
  oppP10: number;
  oppP90: number;
  iters: number;
  seed: number;
}

export interface FactorLoadings {
  game: number;
  teamPass: number;
  teamRush: number;
  own: number;
}

const DEFAULT_CV: Record<string, number> = {
  QB: 0.44,
  RB: 0.63,
  WR: 0.65,
  TE: 0.65,
  K: 0.52,
  DEF: 0.72,
};

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function standardNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function normalCdf(z: number): number {
  // Abramowitz & Stegun 7.1.26 approximation (max error < 1.5e-7)
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x));
  return 0.5 * (1 + sign * y);
}

/**
 * Mean-preserving zero-inflated Log-Normal sample from standard normal z.
 * E[Y] === mean exactly, strictly >= 0, capturing realistic fantasy right-skew.
 */
export function sampleLogNormal(mean: number, cv: number, z: number, zeroProb = 0): number {
  if (mean <= 0) return 0;
  const p0 = Math.min(0.45, Math.max(0, zeroProb));
  const u = normalCdf(z);
  if (p0 > 0 && u <= p0) return 0;
  const condMean = mean / (1 - p0);
  // Match unconditional variance: Var(Y) = (mean * cv)^2
  const targetVar = (mean * Math.max(0.05, cv)) ** 2;
  const condVar = Math.max(1e-6, targetVar / (1 - p0) - p0 * condMean * condMean);
  const sigma2 = Math.log(1 + condVar / (condMean * condMean));
  const muLn = Math.log(condMean) - 0.5 * sigma2;
  return Math.exp(muLn + Math.sqrt(sigma2) * z);
}

/**
 * Calibrated 4-factor loadings yielding realistic within-game residual correlations:
 * QB-WR ~ +0.33, QB-TE ~ +0.29, QB-RB ~ +0.08, RB-WR ~ -0.02, DEF negatively tied to shootout.
 */
export function factorLoadings(pos: string): FactorLoadings {
  const p = pos.toUpperCase();
  let game = 0.14;
  let teamPass = 0.1;
  let teamRush = 0.05;
  if (p === "QB") {
    game = 0.18;
    teamPass = 0.58;
    teamRush = 0.05;
  } else if (p === "WR") {
    game = 0.18;
    teamPass = 0.52;
    teamRush = -0.1;
  } else if (p === "TE") {
    game = 0.15;
    teamPass = 0.45;
    teamRush = -0.08;
  } else if (p === "RB") {
    game = 0.12;
    teamPass = 0.1;
    teamRush = 0.45;
  } else if (p === "K") {
    game = 0.2;
    teamPass = 0.18;
    teamRush = 0.12;
  } else if (p === "DEF" || p === "DST") {
    game = -0.35;
    teamPass = -0.15;
    teamRush = 0.25;
  }
  const sq = Math.min(0.95, game * game + teamPass * teamPass + teamRush * teamRush);
  return { game, teamPass, teamRush, own: Math.sqrt(1 - sq) };
}

function quantile(sorted: Float64Array, q: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[idx]!;
}

/**
 * Seeded 4-factor copula + Log-Normal Monte Carlo matchup simulator.
 * Preserves within-game stacking & cross-lineup covariance (hedge/block effects).
 */
export function simulateMatchup(
  myLineup: SimPlayer[],
  oppLineup: SimPlayer[],
  opts: { iters?: number; seed?: number } = {},
): MatchupSimResult {
  const iters = Math.max(200, opts.iters ?? 4000);
  const seed = opts.seed ?? 1337;
  const rng = mulberry32(seed);

  const all = [...myLineup, ...oppLineup];
  const games = Array.from(new Set(all.map((p) => p.gameKey || p.team || "UNK"))).sort();
  const teams = Array.from(new Set(all.map((p) => p.team || "UNK"))).sort();
  const gameIdx = new Map(games.map((g, i) => [g, i]));
  const teamIdx = new Map(teams.map((t, i) => [t, i]));

  const myTotals = new Float64Array(iters);
  const oppTotals = new Float64Array(iters);
  const gLatent = new Float64Array(games.length);
  const pLatent = new Float64Array(teams.length);
  const rLatent = new Float64Array(teams.length);

  let wins = 0;
  let mySum = 0;
  let oppSum = 0;

  for (let it = 0; it < iters; it++) {
    for (let g = 0; g < games.length; g++) gLatent[g] = standardNormal(rng);
    for (let t = 0; t < teams.length; t++) {
      const zPass = standardNormal(rng);
      const zRushRaw = standardNormal(rng);
      pLatent[t] = zPass;
      // Mild negative pass/rush game-script correlation (-0.15)
      rLatent[t] = -0.15 * zPass + Math.sqrt(1 - 0.15 * 0.15) * zRushRaw;
    }

    let myScore = 0;
    for (const pl of myLineup) {
      if (pl.proj <= 0) continue;
      const f = factorLoadings(pl.pos);
      const gi = gameIdx.get(pl.gameKey || pl.team || "UNK")!;
      const ti = teamIdx.get(pl.team || "UNK")!;
      const z = f.game * gLatent[gi]! + f.teamPass * pLatent[ti]! + f.teamRush * rLatent[ti]! + f.own * standardNormal(rng);
      const cv = pl.cv ?? DEFAULT_CV[pl.pos.toUpperCase()] ?? 0.58;
      myScore += sampleLogNormal(pl.proj, cv, z);
    }

    let oppScore = 0;
    for (const pl of oppLineup) {
      if (pl.proj <= 0) continue;
      const f = factorLoadings(pl.pos);
      const gi = gameIdx.get(pl.gameKey || pl.team || "UNK")!;
      const ti = teamIdx.get(pl.team || "UNK")!;
      const z = f.game * gLatent[gi]! + f.teamPass * pLatent[ti]! + f.teamRush * rLatent[ti]! + f.own * standardNormal(rng);
      const cv = pl.cv ?? DEFAULT_CV[pl.pos.toUpperCase()] ?? 0.58;
      oppScore += sampleLogNormal(pl.proj, cv, z);
    }

    myTotals[it] = myScore;
    oppTotals[it] = oppScore;
    mySum += myScore;
    oppSum += oppScore;
    if (myScore > oppScore) wins++;
  }

  myTotals.sort();
  oppTotals.sort();

  return {
    winProb: wins / iters,
    myMean: mySum / iters,
    myP10: quantile(myTotals, 0.1),
    myP90: quantile(myTotals, 0.9),
    oppMean: oppSum / iters,
    oppP10: quantile(oppTotals, 0.1),
    oppP90: quantile(oppTotals, 0.9),
    iters,
    seed,
  };
}

/**
 * Power-method sportsbook odds de-vigging (Clarke, Kovalchik & Ingram 2017).
 * Finds exponent k >= 1 such that sum((1 / odds_i)^k) = 1.
 */
export function devigPower(decimalOdds: number[]): number[] {
  const implied = decimalOdds.map((o) => (o > 1 ? 1 / o : 0.5));
  const booksum = implied.reduce((a, b) => a + b, 0);
  if (booksum <= 1) return implied.map((q) => q / (booksum || 1));
  let lo = 1.0;
  let hi = 20.0;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    const s = implied.reduce((acc, q) => acc + Math.pow(q, mid), 0);
    if (s > 1) lo = mid;
    else hi = mid;
  }
  const k = 0.5 * (lo + hi);
  const raw = implied.map((q) => Math.pow(q, k));
  const total = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map((p) => p / total);
}

export interface FaabRival {
  budget: number;
  needsPos: boolean;
  aggressiveness?: number; // 1.0 = league average
}

export interface FaabBidResult {
  bid: number;
  winProb: number;
  expectedSurplus: number;
  focalNote: string;
}

const FOCAL_POINTS = new Set([5, 10, 15, 20, 25, 30, 40, 50]);

/**
 * First-Price Sealed-Bid FAAB Optimizer:
 * Maximizes (deltaTitleEquity - lambda * b) * P(B_max < b) over integer bids 0..myBudget,
 * incorporating rival budget caps, Sleeper trending velocity, and human focal-point spikes ($5/$10/$15/$20).
 */
export function optimizeFaabBid(opts: {
  myBudget: number;
  deltaTitle: number;
  trending24h: number;
  weeksLeft: number;
  rivals: FaabRival[];
  tieWinProb?: number;
}): FaabBidResult {
  const maxBid = Math.max(0, Math.floor(opts.myBudget));
  if (maxBid === 0 || opts.deltaTitle <= 0) {
    return { bid: 0, winProb: 0, expectedSurplus: 0, focalNote: "Zero budget or zero title lift." };
  }

  // Marginal title-equity shadow price per $1 FAAB decays as remaining weeks shrink
  const weeksFactor = Math.pow(Math.max(1, opts.weeksLeft) / 14, 0.75);
  const lambda = 0.00045 * weeksFactor;
  const trendScore = Math.log1p(Math.max(0, opts.trending24h)) / 12; // ~0..1.1
  const tieProb = opts.tieWinProb ?? 0.5;

  // Build per-rival discrete bid PMF over 0..maxBid+1
  const rivalPmf = (r: FaabRival): Float64Array => {
    const cap = Math.max(0, Math.floor(r.budget));
    const pmf = new Float64Array(cap + 1);
    if (cap === 0) {
      pmf[0] = 1;
      return pmf;
    }
    const agg = r.aggressiveness ?? 1.0;
    const partLogit = -1.7 + (r.needsPos ? 1.35 : -0.35) + 1.55 * trendScore + 0.4 * (agg - 1);
    const qPart = 1 / (1 + Math.exp(-partLogit));
    pmf[0] = 1 - qPart;

    const targetMean = Math.max(2, (3 + 18 * trendScore + (r.needsPos ? 5 : 0)) * agg);
    const muLn = Math.log(targetMean) - 0.18;
    const sdLn = 0.6;
    let sum = 0;
    const raw = new Float64Array(cap + 1);
    for (let b = 1; b <= cap; b++) {
      const z = (Math.log(b) - muLn) / sdLn;
      let w = Math.exp(-0.5 * z * z) / b;
      // Human round-number focal point clustering ($5, $10, $15, $20, $25...)
      if (FOCAL_POINTS.has(b)) w *= 2.4;
      raw[b] = w;
      sum += w;
    }
    if (sum > 0) {
      for (let b = 1; b <= cap; b++) pmf[b] = qPart * (raw[b]! / sum);
    } else {
      pmf[0] = 1;
    }
    return pmf;
  };

  const pmfs = opts.rivals.map(rivalPmf);
  const cdfs = pmfs.map((pmf) => {
    const cdf = new Float64Array(pmf.length);
    let acc = 0;
    for (let i = 0; i < pmf.length; i++) {
      acc += pmf[i]!;
      cdf[i] = acc;
    }
    return cdf;
  });

  let bestBid = 0;
  let bestSurplus = -Infinity;
  let bestWin = 0;

  for (let b = 0; b <= maxBid; b++) {
    let pStrictWin = 1;
    let pWeakWin = 1;
    for (const cdf of cdfs) {
      const pLt = b === 0 ? 0 : cdf[Math.min(b - 1, cdf.length - 1)]!;
      const pLe = cdf[Math.min(b, cdf.length - 1)]!;
      pStrictWin *= pLt;
      pWeakWin *= pLe;
    }
    const pTie = Math.max(0, pWeakWin - pStrictWin);
    const pWin = pStrictWin + tieProb * pTie;
    const surplus = (opts.deltaTitle - lambda * b) * pWin;
    if (surplus > bestSurplus) {
      bestSurplus = surplus;
      bestBid = b;
      bestWin = pWin;
    }
  }

  const focalNote =
    FOCAL_POINTS.has(bestBid - 1)
      ? `$${bestBid} steps $1 above the $${bestBid - 1} human focal cluster`
      : `Shaded for ${opts.rivals.filter((r) => r.needsPos).length} needy rival(s) and budget caps`;

  return { bid: bestBid, winProb: bestWin, expectedSurplus: bestSurplus, focalNote };
}
