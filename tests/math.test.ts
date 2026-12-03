import { describe, expect, test } from "bun:test";
import {
  devigPower,
  factorLoadings,
  mulberry32,
  optimizeFaabBid,
  sampleLogNormal,
  simulateMatchup,
  standardNormal,
} from "../src/math/sim.ts";
import { baselineProjection, buildSnapshotFromSleeperData } from "../src/providers/sleeper.ts";

describe("Quantitative Math Primitives (src/math/sim.ts)", () => {
  test("sampleLogNormal preserves mean accurately, stays non-negative, and exhibits right skew", () => {
    const rng = mulberry32(42);
    const n = 25000;
    const mean = 14.0;
    const cv = 0.65;
    const draws = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = sampleLogNormal(mean, cv, standardNormal(rng));
      expect(v).toBeGreaterThanOrEqual(0);
      draws[i] = v;
      sum += v;
    }
    const empMean = sum / n;
    expect(Math.abs(empMean - mean) / mean).toBeLessThan(0.025);
    draws.sort();
    const p10 = draws[Math.floor(n * 0.1)]!;
    const p90 = draws[Math.floor(n * 0.9)]!;
    // Right skew: upper tail distance exceeds lower tail distance
    expect(p90 - empMean).toBeGreaterThan(empMean - p10);
  });

  test("4-factor copula gives same-team QB+WR stack higher variance/ceiling than unstacked pair", () => {
    const opp = [{ id: "o1", pos: "QB", team: "KC", proj: 20 }, { id: "o2", pos: "WR", team: "KC", proj: 15 }];
    const stacked = [
      { id: "qb", pos: "QB", team: "BUF", gameKey: "BUF@MIA", proj: 20 },
      { id: "wr", pos: "WR", team: "BUF", gameKey: "BUF@MIA", proj: 15 },
    ];
    const unstacked = [
      { id: "qb", pos: "QB", team: "BUF", gameKey: "BUF@MIA", proj: 20 },
      { id: "wr", pos: "WR", team: "DET", gameKey: "DET@MIN", proj: 15 },
    ];
    const s1 = simulateMatchup(stacked, opp, { iters: 8000, seed: 99 });
    const s2 = simulateMatchup(unstacked, opp, { iters: 8000, seed: 99 });
    // Exact seed reproducibility
    const s1Repeat = simulateMatchup(stacked, opp, { iters: 8000, seed: 99 });
    expect(s1Repeat.winProb).toBe(s1.winProb);
    expect(s1Repeat.myP90).toBe(s1.myP90);
    // Stacked QB+WR produces wider spread (higher p90 ceiling) at equal mean
    expect(s1.myP90 - s1.myP10).toBeGreaterThan(s2.myP90 - s2.myP10);
    expect(factorLoadings("QB").teamPass).toBeGreaterThan(0.5);
  });

  test("devigPower sums to 1.0 and discounts longshots more than multiplicative de-vigging", () => {
    const even = devigPower([1.91, 1.91]);
    expect(Math.abs(even[0]! + even[1]! - 1)).toBeLessThan(1e-6);
    expect(Math.abs(even[0]! - 0.5)).toBeLessThan(1e-4);

    const skewed = devigPower([1.3, 3.8]);
    expect(Math.abs(skewed[0]! + skewed[1]! - 1)).toBeLessThan(1e-6);
    const multLongshot = (1 / 3.8) / (1 / 1.3 + 1 / 3.8);
    // Power method loads more vig onto the underdog (favorite-longshot bias)
    expect(skewed[1]!).toBeLessThan(multLongshot);
  });

  test("optimizeFaabBid scales with title lift and respects remaining budget", () => {
    const rivals = [
      { budget: 40, needsPos: true },
      { budget: 25, needsPos: true },
      { budget: 15, needsPos: false },
    ];
    const big = optimizeFaabBid({ myBudget: 60, deltaTitle: 0.04, trending24h: 120000, weeksLeft: 5, rivals });
    const small = optimizeFaabBid({ myBudget: 60, deltaTitle: 0.005, trending24h: 5000, weeksLeft: 5, rivals });
    expect(big.bid).toBeGreaterThan(small.bid);
    expect(big.bid).toBeLessThanOrEqual(60);
    expect(big.winProb).toBeGreaterThan(0.5);
  });
});

describe("Offline Sleeper Snapshot Transformer (src/providers/sleeper.ts)", () => {
  test("converts raw Sleeper payloads into cited snapshot with optimal swap and FAAB bids", () => {
    const players = {
      p_qb: { player_id: "p_qb", full_name: "Demo QB", position: "QB", team: "BUF", search_rank: 12 },
      p_rb1: { player_id: "p_rb1", full_name: "Injured RB", position: "RB", team: "DET", injury_status: "Out", search_rank: 20 },
      p_rb2: { player_id: "p_rb2", full_name: "Healthy RB", position: "RB", team: "CIN", search_rank: 35 },
      p_wr1: { player_id: "p_wr1", full_name: "Alpha WR", position: "WR", team: "MIN", search_rank: 8 },
      p_fa: { player_id: "p_fa", full_name: "Breakout TE", position: "TE", team: "MIA", search_rank: 45 },
    };
    expect(baselineProjection(players.p_rb1)).toBe(0);
    expect(baselineProjection(players.p_rb2)).toBeGreaterThan(10);

    const snap = buildSnapshotFromSleeperData({
      ownerHandle: "demo_gm",
      season: 2026,
      week: 12,
      stamp: "2026-12-01T12:00:00Z",
      players,
      trending: [{ player_id: "p_fa", count: 85000 }],
      bundles: [
        {
          config: {
            key: "test-league",
            name: "Test League",
            platform: "sleeper",
            leagueId: "111",
            format: "redraft",
            scoring: "1QB · PPR",
            teams: 10,
            faabBudget: 100,
            tradeDeadlineWeek: 12,
            rosterSlots: ["QB", "RB", "WR"],
          },
          users: [
            { user_id: "u1", username: "demo_gm", display_name: "Demo GM" },
            { user_id: "u2", username: "rival_gm", display_name: "Rival GM" },
          ],
          rosters: [
            {
              roster_id: 1,
              owner_id: "u1",
              players: ["p_qb", "p_rb1", "p_rb2", "p_wr1"],
              starters: ["p_qb", "p_rb1", "p_wr1"],
              settings: { wins: 8, losses: 3, waiver_budget_used: 30 },
            },
            {
              roster_id: 2,
              owner_id: "u2",
              players: ["p_qb", "p_rb2", "p_wr1"],
              starters: ["p_qb", "p_rb2", "p_wr1"],
              settings: { wins: 7, losses: 4, waiver_budget_used: 65 },
            },
          ],
          matchups: [
            { roster_id: 1, matchup_id: 1, starters: ["p_qb", "p_rb1", "p_wr1"] },
            { roster_id: 2, matchup_id: 1, starters: ["p_qb", "p_rb2", "p_wr1"] },
          ],
        },
      ],
    });

    expect(snap.leagues.length).toBe(1);
    expect(snap.runbook.open.length).toBe(1);
    expect(snap.runbook.open[0]!.pri).toBe(0);
    expect(snap.runbook.open[0]!.title).toContain("Healthy RB");
    expect(snap.waivers["test-league"]![0]!.player).toBe("Breakout TE");
    expect(snap.waivers["test-league"]![0]!.bid).toBeGreaterThan(0);
    expect(snap.rivals[0]!.faabLeft).toBe(35);
  });
});
