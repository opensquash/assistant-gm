import { describe, expect, test } from "bun:test";
import type { LeagueConfig, StrategyFile } from "../src/config.ts";
import {
  parseCsv,
  parseFantasyCalcValues,
  parseNflverseScheduleCsv,
  parseNflverseSnapsCsv,
  parseScoringProfile,
  parseSleeperProjections,
} from "../src/providers/feeds.ts";
import {
  buildSnapshotFromSleeperData,
  type SleeperPlayer,
} from "../src/providers/sleeper.ts";

const TEST_LEAGUE: LeagueConfig = {
  key: "dynasty",
  name: "Test Dynasty League",
  platform: "sleeper",
  leagueId: "999999999999999999",
  format: "dynasty",
  scoring: "SF · 0.5 PPR · +0.5 TE · 6pt Pass TD",
  teams: 12,
  faabBudget: 100,
  tradeDeadlineWeek: 13,
  rosterSlots: ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX"],
};

describe("FF Data Feeds & Sleeper Deep Sync (Offline Deterministic)", () => {
  test("parseScoringProfile extracts PPR, TE premium, pass TD, and superflex", () => {
    const sf = parseScoringProfile(TEST_LEAGUE);
    expect(sf).toEqual({ ppr: 0.5, tePremium: 0.5, passTd: 6, isSuperflex: true });

    const redraft = parseScoringProfile({
      ...TEST_LEAGUE,
      format: "redraft",
      scoring: "1QB · Full PPR · 4pt Pass TD",
      rosterSlots: ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"],
    });
    expect(redraft).toEqual({ ppr: 1, tePremium: 0, passTd: 4, isSuperflex: false });
  });

  test("parseSleeperProjections applies TE premium and 6pt passing TD adjustments", () => {
    const scoring = parseScoringProfile(TEST_LEAGUE);
    const parsed = parseSleeperProjections(
      [
        {
          player_id: "qb1",
          opponent: "KC",
          player: { position: "QB" },
          stats: { pts_half_ppr: 21.0, pass_td: 2.0 },
        },
        {
          player_id: "te1",
          opponent: "PHI",
          player: { position: "TE" },
          stats: { pts_half_ppr: 11.0, rec: 6.0 },
        },
      ],
      scoring,
    );
    // QB: 21.0 + 2.0 * (6 - 4) = 25.0
    expect(parsed.qb1?.proj).toBe(25.0);
    expect(parsed.qb1?.opponent).toBe("KC");
    // TE: 11.0 + 6.0 * 0.5 = 14.0
    expect(parsed.te1?.proj).toBe(14.0);
  });

  test("parseFantasyCalcValues indexes by sleeperId and normalized name|pos", () => {
    const idx = parseFantasyCalcValues([
      {
        value: 7400,
        overallRank: 8,
        positionRank: 3,
        trend30Day: 210,
        player: { name: "Marvin Harrison Jr.", position: "WR", maybeTeam: "ARI", sleeperId: "11628" },
      },
    ]);
    expect(idx.bySleeperId["11628"]?.value).toBe(7400);
    expect(idx.byNamePos["marvinharrison|WR"]?.overallRank).toBe(8);
  });

  test("parseCsv, parseNflverseScheduleCsv, and parseNflverseSnapsCsv extract Vegas lines, spreads, gameKey, and trailing snaps", () => {
    const rows = parseCsv('a,b\n"hello, world","quote ""ok"""\n');
    expect(rows).toEqual([{ a: "hello, world", b: 'quote "ok"' }]);

    const gamesCsv = [
      "season,week,weekday,gametime,away_team,home_team,spread_line,total_line",
      "2026,12,Sunday,16:25,BUF,KC,2.5,51.5",
      "2026,12,Thursday,20:15,DET,GB,-3.0,49.0",
    ].join("\n");
    const sched = parseNflverseScheduleCsv(gamesCsv, 2026, 12);
    expect(sched.KC).toEqual({
      team: "KC",
      opponent: "vs BUF",
      gameKey: "BUF@KC",
      vegasTotal: 51.5,
      spread: -2.5,
      kickoff: "Sun 16:25",
      isHome: true,
    });
    expect(sched.BUF).toEqual({
      team: "BUF",
      opponent: "@KC",
      gameKey: "BUF@KC",
      vegasTotal: 51.5,
      spread: 2.5,
      kickoff: "Sun 16:25",
      isHome: false,
    });
    // Team absent from week 12 games is on BYE
    expect(sched.DAL).toBeUndefined();

    const snapsCsv = [
      "week,player,position,offense_pct",
      "10,Test Receiver,WR,0.88",
      "11,Test Receiver,WR,0.92",
      "12,Test Receiver,WR,0.96",
    ].join("\n");
    const snaps = parseNflverseSnapsCsv(snapsCsv, 12);
    expect(snaps["testreceiver|WR"]).toBe(92.0);
  });

  test("buildSnapshotFromSleeperData wires real Vegas lines, BYE alerts, rival trade history, FantasyCalc arbitrage, panic drops, and trade packages respecting protectCore", () => {
    const players: Record<string, SleeperPlayer> = {
      p_qb1: { player_id: "p_qb1", full_name: "Anchor QB", position: "QB", team: "BUF", search_rank: 5 },
      p_qb2: { player_id: "p_qb2", full_name: "Surplus QB2", position: "QB", team: "KC", search_rank: 30 },
      p_qb3: { player_id: "p_qb3", full_name: "Surplus QB3", position: "QB", team: "DET", search_rank: 45 },
      p_rb1: { player_id: "p_rb1", full_name: "My RB1", position: "RB", team: "BUF", search_rank: 18 },
      p_rb2: { player_id: "p_rb2", full_name: "Bye RB2", position: "RB", team: "DAL", search_rank: 65 },
      p_rb3: { player_id: "p_rb3", full_name: "Bench RB3", position: "RB", team: "KC", search_rank: 70 },
      p_wr1: { player_id: "p_wr1", full_name: "My WR1", position: "WR", team: "KC", search_rank: 12 },
      p_wr2: { player_id: "p_wr2", full_name: "My WR2", position: "WR", team: "DET", search_rank: 28 },
      p_wr3: { player_id: "p_wr3", full_name: "Bench WR3", position: "WR", team: "BUF", search_rank: 55 },
      p_te1: { player_id: "p_te1", full_name: "Weak TE", position: "TE", team: "GB", search_rank: 160 },
      r_qb1: { player_id: "r_qb1", full_name: "Rival Weak QB", position: "QB", team: "GB", search_rank: 150 },
      r_rb1: { player_id: "r_rb1", full_name: "Rival Star RB", position: "RB", team: "DET", search_rank: 14 },
      r_rb2: { player_id: "r_rb2", full_name: "Rival RB2", position: "RB", team: "GB", search_rank: 24 },
      r_rb3: { player_id: "r_rb3", full_name: "Rival RB3", position: "RB", team: "KC", search_rank: 48 },
      r_wr1: { player_id: "r_wr1", full_name: "Rival WR1", position: "WR", team: "BUF", search_rank: 15 },
      r_wr2: { player_id: "r_wr2", full_name: "Rival WR2", position: "WR", team: "GB", search_rank: 32 },
      r_te1: { player_id: "r_te1", full_name: "Rival Elite TE", position: "TE", team: "KC", search_rank: 19 },
      r_te2: { player_id: "r_te2", full_name: "Rival Bench TE", position: "TE", team: "DET", search_rank: 52 },
      fa_add: { player_id: "fa_add", full_name: "Waiver Breakout", position: "WR", team: "BUF", search_rank: 75 },
      fa_drop: { player_id: "fa_drop", full_name: "Panic Drop RB", position: "RB", team: "GB", search_rank: 60 },
    };

    const projections = parseSleeperProjections(
      [
        { player_id: "p_qb1", player: { position: "QB" }, stats: { pts_half_ppr: 22.0, pass_td: 2 } },
        { player_id: "p_qb2", player: { position: "QB" }, stats: { pts_half_ppr: 17.5, pass_td: 1.5 } },
        { player_id: "p_qb3", player: { position: "QB" }, stats: { pts_half_ppr: 15.0, pass_td: 1.2 } },
        { player_id: "p_rb1", player: { position: "RB" }, stats: { pts_half_ppr: 15.8 } },
        { player_id: "p_rb2", player: { position: "RB" }, stats: { pts_half_ppr: 8.5 } },
        { player_id: "p_rb3", player: { position: "RB" }, stats: { pts_half_ppr: 10.2 } },
        { player_id: "p_wr1", player: { position: "WR" }, stats: { pts_half_ppr: 16.4 } },
        { player_id: "p_wr2", player: { position: "WR" }, stats: { pts_half_ppr: 13.5 } },
        { player_id: "p_wr3", player: { position: "WR" }, stats: { pts_half_ppr: 11.4 } },
        { player_id: "p_te1", player: { position: "TE" }, stats: { pts_half_ppr: 5.2, rec: 2 } },
        { player_id: "r_qb1", player: { position: "QB" }, stats: { pts_half_ppr: 11.2, pass_td: 0.8 } },
        { player_id: "r_rb1", player: { position: "RB" }, stats: { pts_half_ppr: 17.4 } },
        { player_id: "r_rb2", player: { position: "RB" }, stats: { pts_half_ppr: 14.2 } },
        { player_id: "r_rb3", player: { position: "RB" }, stats: { pts_half_ppr: 11.0 } },
        { player_id: "r_wr1", player: { position: "WR" }, stats: { pts_half_ppr: 15.9 } },
        { player_id: "r_wr2", player: { position: "WR" }, stats: { pts_half_ppr: 12.8 } },
        { player_id: "r_te1", player: { position: "TE" }, stats: { pts_half_ppr: 13.0, rec: 6 } },
        { player_id: "r_te2", player: { position: "TE" }, stats: { pts_half_ppr: 9.0, rec: 4 } },
        { player_id: "fa_add", player: { position: "WR" }, stats: { pts_half_ppr: 11.5 } },
        { player_id: "fa_drop", player: { position: "RB" }, stats: { pts_half_ppr: 11.8 } },
      ],
      parseScoringProfile(TEST_LEAGUE),
    );

    const marketValues = parseFantasyCalcValues([
      { value: 8500, overallRank: 2, positionRank: 1, trend30Day: 50, player: { name: "Anchor QB", position: "QB", sleeperId: "p_qb1" } },
      { value: 5200, overallRank: 22, positionRank: 8, trend30Day: 120, player: { name: "Surplus QB2", position: "QB", sleeperId: "p_qb2" } },
      { value: 3900, overallRank: 40, positionRank: 13, trend30Day: 40, player: { name: "Surplus QB3", position: "QB", sleeperId: "p_qb3" } },
      { value: 5000, overallRank: 24, positionRank: 3, trend30Day: -80, player: { name: "Rival Elite TE", position: "TE", sleeperId: "r_te1" } },
      { value: 5400, overallRank: 20, positionRank: 6, trend30Day: -30, player: { name: "Rival Star RB", position: "RB", sleeperId: "r_rb1" } },
      { value: 900, overallRank: 130, positionRank: 42, trend30Day: -250, player: { name: "Panic Drop RB", position: "RB", sleeperId: "fa_drop" } },
      { value: 7800, overallRank: 6, positionRank: 2, trend30Day: 500, player: { name: "My WR2", position: "WR", sleeperId: "p_wr2" } },
    ]);

    const schedule = parseNflverseScheduleCsv(
      [
        "season,week,weekday,gametime,away_team,home_team,spread_line,total_line",
        "2026,12,Sunday,16:25,BUF,KC,2.5,51.5",
        "2026,12,Thursday,20:15,DET,GB,-3.0,49.0",
      ].join("\n"),
      2026,
      12,
    );

    const snapPcts = parseNflverseSnapsCsv(
      ["week,player,position,offense_pct", "11,My WR1,WR,0.94", "12,My WR1,WR,0.96"].join("\n"),
      12,
    );

    const strategy: StrategyFile = {
      version: 1,
      gmStyle: {
        defaultPosture: "win-now",
        citationPolicy: "cited",
        acceptanceDisplayCap: 0.45,
        neverAutoMutate: true,
      },
      leagues: {
        dynasty: {
          horizon: "win-now",
          lineupPolicy: "max",
          protectCore: ["Anchor QB"],
          protectPicks: [],
          tradeTargets: ["TE", "RB"],
          surplusPositions: ["QB"],
          notes: "Move surplus QB depth for elite TE/RB",
        },
      },
    };

    const snap = buildSnapshotFromSleeperData({
      ownerHandle: "demo_gm",
      season: 2026,
      week: 12,
      stamp: "2026-11-26T16:00:00Z",
      players,
      trending: [{ player_id: "fa_add", count: 4200 }],
      trendingDrops: [{ player_id: "fa_drop", count: 2400 }],
      schedule,
      snapPcts,
      strategy,
      bundles: [
        {
          config: TEST_LEAGUE,
          users: [
            { user_id: "u1", username: "demo_gm", display_name: "Demo GM" },
            { user_id: "u2", username: "rival_gm", display_name: "Rival GM", metadata: { team_name: "North Stars" } },
          ],
          rosters: [
            {
              roster_id: 1,
              owner_id: "u1",
              starters: ["p_qb1", "p_rb1", "p_rb2", "p_wr1", "p_wr2", "p_te1", "p_rb3", "p_qb2"],
              players: ["p_qb1", "p_qb2", "p_qb3", "p_rb1", "p_rb2", "p_rb3", "p_wr1", "p_wr2", "p_wr3", "p_te1"],
              settings: { wins: 8, losses: 3, waiver_budget_used: 35, fpts: 1450 },
            },
            {
              roster_id: 2,
              owner_id: "u2",
              starters: ["r_qb1", "r_rb1", "r_rb2", "r_wr1", "r_wr2", "r_te1", "r_rb3", "r_te2"],
              players: ["r_qb1", "r_rb1", "r_rb2", "r_rb3", "r_wr1", "r_wr2", "r_te1", "r_te2"],
              settings: { wins: 6, losses: 5, waiver_budget_used: 55, fpts: 1320 },
            },
          ],
          matchups: [
            { roster_id: 1, matchup_id: 1, starters: ["p_qb1", "p_rb1", "p_rb2", "p_wr1", "p_wr2", "p_te1", "p_rb3", "p_qb2"] },
            { roster_id: 2, matchup_id: 1, starters: ["r_qb1", "r_rb1", "r_rb2", "r_wr1", "r_wr2", "r_te1", "r_rb3", "r_te2"] },
          ],
          transactions: [
            { type: "trade", status: "complete", roster_ids: [2, 3] },
            { type: "trade", status: "complete", roster_ids: [2, 4] },
            { type: "waiver", status: "complete", roster_ids: [2], settings: { waiver_bid: 18 } },
          ],
          tradedPicks: [
            { season: "2027", round: 1, roster_id: 5, previous_owner_id: 5, owner_id: 2 },
          ],
          projections,
          marketValues,
        },
      ],
    });

    const lg = snap.leagues[0]!;
    // Real Vegas total, spread, kickoff, and snapPct wired through from nflverse
    const wr1 = lg.startersSet.find((s) => s.player === "My WR1")!;
    expect(wr1.opp).toBe("vs BUF");
    expect(wr1.vegasTotal).toBe(51.5);
    expect(wr1.spread).toBe(-2.5);
    expect(wr1.kickoff).toBe("Sun 16:25");
    expect(wr1.snapPct).toBe(95.0);

    // DAL player detected on BYE and triggers P0 lineup swap alert
    const byeRb = lg.startersSet.find((s) => s.player === "Bye RB2")!;
    expect(byeRb.status).toBe("BYE");
    expect(byeRb.proj).toBe(0);
    expect(snap.runbook.open.some((a) => a.pri === 0 && a.kind === "lineup")).toBe(true);

    // Real rival profiling from Sleeper transactions & traded picks
    expect(snap.rivals.length).toBe(1);
    expect(snap.rivals[0]!.manager).toBe("North Stars");
    expect(snap.rivals[0]!.tradeCount).toBe(2);
    expect(snap.rivals[0]!.tendency).toContain("+1 traded pick");
    expect(snap.rivals[0]!.needs).toContain("QB");

    // Deterministic trade packages generated, never trading protected "Anchor QB", capped at 0.45 acceptance
    const pkgs = snap.trades.dynasty!.packages;
    expect(pkgs.length).toBeGreaterThan(0);
    for (const pkg of pkgs) {
      expect(pkg.give).not.toContain("Anchor QB");
      expect(pkg.pAccept.raw).toBeLessThanOrEqual(0.45);
      expect(pkg.pitch).toContain("North Stars");
    }

    // Panic-drop radar included in waivers and BUY/SELL market arbitrage computed against FantasyCalc
    expect(snap.waivers.dynasty!.some((w) => w.player === "Panic Drop RB")).toBe(true);
    expect(snap.market.dynasty!.some((m) => m.player === "Panic Drop RB" && m.tag === "BUY")).toBe(true);
    expect(snap.market.dynasty!.some((m) => m.player === "My WR2" && m.tag === "SELL")).toBe(true);
  });

  test("trade generator suppresses packages when trade deadline has passed", () => {
    const snap = buildSnapshotFromSleeperData({
      ownerHandle: "demo_gm",
      season: 2026,
      week: 14,
      stamp: "2026-12-03T00:00:00Z",
      players: {
        q1: { player_id: "q1", full_name: "QB One", position: "QB", team: "KC", search_rank: 5 },
        r1: { player_id: "r1", full_name: "RB One", position: "RB", team: "BUF", search_rank: 10 },
      },
      trending: [],
      bundles: [
        {
          config: { ...TEST_LEAGUE, tradeDeadlineWeek: 12 },
          users: [
            { user_id: "u1", username: "demo_gm" },
            { user_id: "u2", username: "rival" },
          ],
          rosters: [
            { roster_id: 1, owner_id: "u1", starters: ["q1"], players: ["q1"] },
            { roster_id: 2, owner_id: "u2", starters: ["r1"], players: ["r1"] },
          ],
          matchups: [],
        },
      ],
    });
    expect(snap.trades.dynasty!.deadlinePassed).toBe(true);
    expect(snap.trades.dynasty!.packages).toEqual([]);
  });
});
