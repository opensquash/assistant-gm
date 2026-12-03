import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DATA_DIR, loadLeagues } from "./config.ts";
import type { EngineSnapshot } from "./types.ts";

export function buildDemoSnapshot(): EngineSnapshot {
  const cfg = loadLeagues();
  const stamp = "2026-11-26T16:00:00Z";
  const c = (file: string, path: string) => `[${file}#${path}@${stamp}]`;

  return {
    stamp,
    season: cfg.season,
    week: cfg.week,
    owner: cfg.owner.displayName,
    leagues: [
      {
        league: "dynasty",
        name: cfg.leagues[0]?.name || "River City Dynasty",
        record: "8-3",
        rank: 2,
        teams: 12,
        playoffProb: { raw: 0.942, display: "94.2%", cite: c("odds.json", "dynasty.playoffProb") },
        byeProb: { raw: 0.618, display: "61.8%", cite: c("odds.json", "dynasty.byeProb") },
        titleProb: { raw: 0.214, display: "21.4%", cite: c("odds.json", "dynasty.titleProb") },
        matchup: {
          opponent: "Harbor Wolves",
          oppRecord: "7-4",
          setPts: 141.6,
          optPts: 149.3,
          oppPts: 138.4,
          setWinProb: 0.562,
          optWinProb: 0.691,
        },
        startersSet: [
          { slot: "QB", player: "Josh Allen", pos: "QB", team: "BUF", opp: "vs KC", proj: 24.8, floor: 18.2, ceil: 33.4, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", snapPct: 100, cite: c("points.json", "dynasty.allen") },
          { slot: "RB", player: "Jahmyr Gibbs", pos: "RB", team: "DET", opp: "@ MIN", proj: 20.6, floor: 13.4, ceil: 30.8, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 68, cite: c("points.json", "dynasty.gibbs") },
          { slot: "RB", player: "Chase Brown", pos: "RB", team: "CIN", opp: "vs BAL", proj: 15.9, floor: 10.1, ceil: 23.7, vegasTotal: 52.5, spread: -1.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 79, cite: c("points.json", "dynasty.cbrown") },
          { slot: "WR", player: "Amon-Ra St. Brown", pos: "WR", team: "DET", opp: "@ MIN", proj: 19.4, floor: 13.8, ceil: 27.9, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.69, snapPct: 92, cite: c("points.json", "dynasty.arsb") },
          { slot: "WR", player: "Tee Higgins", pos: "WR", team: "CIN", opp: "vs BAL", proj: 14.2, floor: 7.4, ceil: 24.8, vegasTotal: 52.5, spread: -1.5, status: "Q", kickoff: "Sun 10:00a", wopr: 0.54, snapPct: 81, cite: c("points.json", "dynasty.higgins") },
          { slot: "TE", player: "Sam LaPorta", pos: "TE", team: "DET", opp: "@ MIN", proj: 13.5, floor: 7.1, ceil: 21.6, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.44, snapPct: 86, cite: c("points.json", "dynasty.laporta") },
          { slot: "FLEX", player: "Jaylen Warren", pos: "RB", team: "PIT", opp: "@ CLE", proj: 10.1, floor: 5.9, ceil: 16.4, vegasTotal: 41.5, spread: -2.0, status: "OK", kickoff: "Sun 10:00a", snapPct: 54, cite: c("points.json", "dynasty.warren") },
          { slot: "SUPER_FLEX", player: "Trevor Lawrence", pos: "QB", team: "JAX", opp: "vs HOU", proj: 18.1, floor: 11.8, ceil: 26.5, vegasTotal: 46.5, spread: 2.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 100, cite: c("points.json", "dynasty.lawrence") },
        ],
        startersOpt: [
          { slot: "QB", player: "Josh Allen", pos: "QB", team: "BUF", opp: "vs KC", proj: 24.8, floor: 18.2, ceil: 33.4, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", snapPct: 100, cite: c("points.json", "dynasty.allen") },
          { slot: "RB", player: "Jahmyr Gibbs", pos: "RB", team: "DET", opp: "@ MIN", proj: 20.6, floor: 13.4, ceil: 30.8, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 68, cite: c("points.json", "dynasty.gibbs") },
          { slot: "RB", player: "Chase Brown", pos: "RB", team: "CIN", opp: "vs BAL", proj: 15.9, floor: 10.1, ceil: 23.7, vegasTotal: 52.5, spread: -1.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 79, cite: c("points.json", "dynasty.cbrown") },
          { slot: "WR", player: "Amon-Ra St. Brown", pos: "WR", team: "DET", opp: "@ MIN", proj: 19.4, floor: 13.8, ceil: 27.9, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.69, snapPct: 92, cite: c("points.json", "dynasty.arsb") },
          { slot: "WR", player: "Tee Higgins", pos: "WR", team: "CIN", opp: "vs BAL", proj: 14.2, floor: 7.4, ceil: 24.8, vegasTotal: 52.5, spread: -1.5, status: "Q", kickoff: "Sun 10:00a", wopr: 0.54, snapPct: 81, cite: c("points.json", "dynasty.higgins") },
          { slot: "TE", player: "Sam LaPorta", pos: "TE", team: "DET", opp: "@ MIN", proj: 13.5, floor: 7.1, ceil: 21.6, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.44, snapPct: 86, cite: c("points.json", "dynasty.laporta") },
          { slot: "FLEX", player: "Ladd McConkey", pos: "WR", team: "LAC", opp: "vs LV", proj: 17.8, floor: 11.9, ceil: 26.2, vegasTotal: 46.0, spread: -6.5, status: "OK", kickoff: "Sun 1:05p", wopr: 0.63, snapPct: 88, cite: c("points.json", "dynasty.mcconkey") },
          { slot: "SUPER_FLEX", player: "Trevor Lawrence", pos: "QB", team: "JAX", opp: "vs HOU", proj: 18.1, floor: 11.8, ceil: 26.5, vegasTotal: 46.5, spread: 2.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 100, cite: c("points.json", "dynasty.lawrence") },
        ],
        bench: [
          { slot: "BN", player: "Ladd McConkey", pos: "WR", team: "LAC", opp: "vs LV", proj: 17.8, floor: 11.9, ceil: 26.2, vegasTotal: 46.0, spread: -6.5, status: "OK", kickoff: "Sun 1:05p", wopr: 0.63, snapPct: 88, cite: c("points.json", "dynasty.mcconkey") },
          { slot: "BN", player: "Bo Nix", pos: "QB", team: "DEN", opp: "vs ATL", proj: 16.4, floor: 10.7, ceil: 24.1, vegasTotal: 45.5, spread: -1.5, status: "OK", kickoff: "Sun 1:05p", snapPct: 100, cite: c("points.json", "dynasty.nix") },
          { slot: "BN", player: "Tucker Kraft", pos: "TE", team: "GB", opp: "vs SF", proj: 11.2, floor: 5.5, ceil: 18.9, vegasTotal: 47.0, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", wopr: 0.37, snapPct: 82, cite: c("points.json", "dynasty.kraft") },
        ],
      },
      {
        league: "redraft",
        name: cfg.leagues[1]?.name || "Metro PPR League",
        record: "7-4",
        rank: 3,
        teams: 10,
        playoffProb: { raw: 0.876, display: "87.6%", cite: c("odds.json", "redraft.playoffProb") },
        byeProb: { raw: 0.341, display: "34.1%", cite: c("odds.json", "redraft.byeProb") },
        titleProb: { raw: 0.168, display: "16.8%", cite: c("odds.json", "redraft.titleProb") },
        matchup: {
          opponent: "Summit Falcons",
          oppRecord: "8-3",
          setPts: 126.2,
          optPts: 130.8,
          oppPts: 131.5,
          setWinProb: 0.418,
          optWinProb: 0.489,
        },
        startersSet: [
          { slot: "QB", player: "Josh Allen", pos: "QB", team: "BUF", opp: "vs KC", proj: 23.1, floor: 16.9, ceil: 31.8, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", snapPct: 100, cite: c("points.json", "redraft.allen") },
          { slot: "RB", player: "Bucky Irving", pos: "RB", team: "TB", opp: "@ NYG", proj: 17.3, floor: 11.4, ceil: 25.4, vegasTotal: 45.0, spread: -5.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 64, cite: c("points.json", "redraft.irving") },
          { slot: "RB", player: "Rico Dowdle", pos: "RB", team: "DAL", opp: "@ WAS", proj: 12.1, floor: 7.4, ceil: 18.2, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 62, cite: c("points.json", "redraft.dowdle") },
          { slot: "WR", player: "CeeDee Lamb", pos: "WR", team: "DAL", opp: "@ WAS", proj: 20.8, floor: 14.1, ceil: 30.2, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.74, snapPct: 94, cite: c("points.json", "redraft.lamb") },
          { slot: "WR", player: "Zay Flowers", pos: "WR", team: "BAL", opp: "@ CIN", proj: 15.6, floor: 8.8, ceil: 25.9, vegasTotal: 52.5, spread: 1.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.59, snapPct: 87, cite: c("points.json", "redraft.flowers") },
          { slot: "TE", player: "Hunter Henry", pos: "TE", team: "NE", opp: "@ MIA", proj: 8.6, floor: 4.2, ceil: 14.8, vegasTotal: 44.5, spread: 6.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.41, snapPct: 84, cite: c("points.json", "redraft.henry") },
          { slot: "FLEX", player: "Khalil Shakir", pos: "WR", team: "BUF", opp: "vs KC", proj: 13.4, floor: 9.8, ceil: 19.2, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", wopr: 0.51, snapPct: 77, cite: c("points.json", "redraft.shakir") },
          { slot: "K", player: "Brandon Aubrey", pos: "K", team: "DAL", opp: "@ WAS", proj: 9.1, floor: 5.0, ceil: 14.5, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", cite: c("points.json", "redraft.aubrey") },
          { slot: "DEF", player: "Broncos DST", pos: "DEF", team: "DEN", opp: "vs ATL", proj: 6.2, floor: 2.0, ceil: 13.0, vegasTotal: 45.5, spread: -1.5, status: "OK", kickoff: "Sun 1:05p", cite: c("points.json", "redraft.den") },
        ],
        startersOpt: [
          { slot: "QB", player: "Josh Allen", pos: "QB", team: "BUF", opp: "vs KC", proj: 23.1, floor: 16.9, ceil: 31.8, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", snapPct: 100, cite: c("points.json", "redraft.allen") },
          { slot: "RB", player: "Bucky Irving", pos: "RB", team: "TB", opp: "@ NYG", proj: 17.3, floor: 11.4, ceil: 25.4, vegasTotal: 45.0, spread: -5.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 64, cite: c("points.json", "redraft.irving") },
          { slot: "RB", player: "Rico Dowdle", pos: "RB", team: "DAL", opp: "@ WAS", proj: 12.1, floor: 7.4, ceil: 18.2, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", snapPct: 62, cite: c("points.json", "redraft.dowdle") },
          { slot: "WR", player: "CeeDee Lamb", pos: "WR", team: "DAL", opp: "@ WAS", proj: 20.8, floor: 14.1, ceil: 30.2, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.74, snapPct: 94, cite: c("points.json", "redraft.lamb") },
          { slot: "WR", player: "Zay Flowers", pos: "WR", team: "BAL", opp: "@ CIN", proj: 15.6, floor: 8.8, ceil: 25.9, vegasTotal: 52.5, spread: 1.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.59, snapPct: 87, cite: c("points.json", "redraft.flowers") },
          { slot: "TE", player: "Jonnu Smith", pos: "TE", team: "MIA", opp: "vs NE", proj: 13.2, floor: 7.4, ceil: 22.4, vegasTotal: 44.5, spread: -6.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.52, snapPct: 76, cite: c("points.json", "redraft.jsmith") },
          { slot: "FLEX", player: "Khalil Shakir", pos: "WR", team: "BUF", opp: "vs KC", proj: 13.4, floor: 9.8, ceil: 19.2, vegasTotal: 51.5, spread: -2.5, status: "OK", kickoff: "Sun 1:25p", wopr: 0.51, snapPct: 77, cite: c("points.json", "redraft.shakir") },
          { slot: "K", player: "Brandon Aubrey", pos: "K", team: "DAL", opp: "@ WAS", proj: 9.1, floor: 5.0, ceil: 14.5, vegasTotal: 46.5, spread: 4.5, status: "OK", kickoff: "Sun 10:00a", cite: c("points.json", "redraft.aubrey") },
          { slot: "DEF", player: "Broncos DST", pos: "DEF", team: "DEN", opp: "vs ATL", proj: 6.2, floor: 2.0, ceil: 13.0, vegasTotal: 45.5, spread: -1.5, status: "OK", kickoff: "Sun 1:05p", cite: c("points.json", "redraft.den") },
        ],
        bench: [
          { slot: "BN", player: "Jonnu Smith", pos: "TE", team: "MIA", opp: "vs NE", proj: 13.2, floor: 7.4, ceil: 22.4, vegasTotal: 44.5, spread: -6.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.52, snapPct: 76, cite: c("points.json", "redraft.jsmith") },
          { slot: "BN", player: "Jameson Williams", pos: "WR", team: "DET", opp: "@ MIN", proj: 12.9, floor: 4.6, ceil: 26.8, vegasTotal: 50.0, spread: -3.5, status: "OK", kickoff: "Sun 10:00a", wopr: 0.46, snapPct: 74, cite: c("points.json", "redraft.jamo") },
        ],
      },
    ],
    runbook: {
      nextLock: { display: "Sun 10:00a PT" },
      open: [
        {
          id: "dynasty-flex-swap",
          pri: 0,
          league: "dynasty",
          kind: "lineup",
          title: "Start Ladd McConkey over Jaylen Warren at FLEX",
          why: "+7.7 projected pts and +12.9% matchup win probability; LAC -6.5 favorite with 0.63 WOPR.",
          lock: { display: "Sun 10:00a", iso: "2026-11-29T18:00:00Z" },
          impact: { raw: 7.7, display: "+7.7 pts (+12.9% win)", cite: c("runbook.json", "open[0].impact") },
        },
        {
          id: "redraft-te-swap",
          pri: 1,
          league: "redraft",
          kind: "lineup",
          title: "Start Jonnu Smith over Hunter Henry at TE (underdog ceiling)",
          why: "Underdog by 5.3 pts — Jonnu Smith adds +4.6 mean and +7.6 ceiling vs NE (0.52 WOPR).",
          lock: { display: "Sun 10:00a", iso: "2026-11-29T18:00:00Z" },
          impact: { raw: 4.6, display: "+4.6 pts (+7.1% win)", cite: c("runbook.json", "open[1].impact") },
        },
      ],
      later: [
        {
          id: "dynasty-trade-1",
          pri: 2,
          league: "dynasty",
          kind: "trade",
          title: "Send Bo Nix + 2027 2nd to Pine Ridge for Kenneth Walker III",
          why: "Converts surplus QB3 into RB2 starter upgrade while keeping Josh Allen, Jahmyr Gibbs, and all 1st-round picks.",
          lock: { display: "No deadline", iso: "2026-12-31T23:59:00Z" },
          impact: { raw: 0.041, display: "+4.1% title · 64% accept", cite: c("trades.json", "dynasty.packages[0]") },
          copy: "Hey! Noticed you need a long-term SF QB2 behind your rebuild core. Would you consider Bo Nix + my 2027 2nd for Kenneth Walker III? Gives you a young starting QB + day-2 capital while helping my playoff push.",
        },
      ],
    },
    trades: {
      dynasty: {
        league: "dynasty",
        name: cfg.leagues[0]?.name || "River City Dynasty",
        deadlinePassed: false,
        packages: [
          {
            rank: 1,
            with: "Pine Ridge Rebuild",
            withRecord: "3-8",
            give: ["Bo Nix", "2027 2nd"],
            get: ["Kenneth Walker III"],
            dTitle: { raw: 0.041, display: "+4.1% title", cite: c("trades.json", "dynasty.packages[0].dTitle") },
            pAccept: { raw: 0.64, display: "64%", cite: c("trades.json", "dynasty.packages[0].pAccept") },
            why: "Pine Ridge ranks 12th at QB2 and trades veteran RBs for picks/youth. Keeps your core & future 1sts intact.",
            pitch: "Hey! Saw you're building around youth and need a starting SF QB2. Would Bo Nix + my 2027 2nd work for Kenneth Walker III?",
          },
          {
            rank: 2,
            with: "Bayou Bandits",
            withRecord: "4-7",
            give: ["Trevor Lawrence", "Tucker Kraft"],
            get: ["Nico Collins"],
            dTitle: { raw: 0.056, display: "+5.6% title", cite: c("trades.json", "dynasty.packages[1].dTitle") },
            pAccept: { raw: 0.48, display: "48%", cite: c("trades.json", "dynasty.packages[1].pAccept") },
            why: "Consolidates surplus QB + TE2 into an alpha WR1 (0.76 WOPR); partner is desperate for QB stability.",
            pitch: "Would you be open to moving Nico Collins for Trevor Lawrence + Tucker Kraft? Solves both your SF QB and TE spots long-term.",
          },
          {
            rank: 3,
            with: "Bayou Bandits",
            withRecord: "4-7",
            give: ["Jaylen Warren"],
            get: ["2027 2nd"],
            dTitle: { raw: 0.012, display: "+1.2% title", cite: c("trades.json", "dynasty.packages[2].dTitle") },
            pAccept: { raw: 0.89, display: "85%+", cite: c("trades.json", "dynasty.packages[2].pAccept") },
            why: "Turns bench RB depth into a liquid future 2nd while keeping starters and core untouched.",
            pitch: "Would you take Jaylen Warren for your 2027 2nd to patch your RB2 spot down the stretch?",
          },
        ],
      },
      redraft: {
        league: "redraft",
        name: cfg.leagues[1]?.name || "Metro PPR League",
        deadlinePassed: true,
        packages: [],
      },
    },
    waivers: {
      dynasty: [
        {
          rank: 1,
          player: "Isaac Guerendo",
          pos: "RB",
          team: "SF",
          drop: "Bench WR5",
          proj: 11.4,
          bid: 16,
          winBidProb: 0.74,
          dTitle: { raw: 0.018, display: "+1.8% title", cite: c("waivers.json", "dynasty[0]") },
          why: "High-leverage contingent RB upside; $16 shades $1 above $15 human focal point and clears top RB-needy rival's $14 remaining FAAB.",
        },
      ],
      redraft: [
        {
          rank: 1,
          player: "Zach Ertz",
          pos: "TE",
          team: "WAS",
          drop: "Hunter Henry",
          proj: 10.9,
          bid: 7,
          winBidProb: 0.81,
          dTitle: { raw: 0.014, display: "+1.4% title", cite: c("waivers.json", "redraft[0]") },
          why: "Red-zone TE floor insurance with 22% red-zone target share; $7 beats $5 focal cluster.",
        },
        {
          rank: 2,
          player: "Chargers DST",
          pos: "DEF",
          team: "LAC",
          drop: "Broncos DST",
          proj: 8.8,
          bid: 3,
          winBidProb: 0.78,
          dTitle: { raw: 0.011, display: "+1.1% title", cite: c("waivers.json", "redraft[1]") },
          why: "Home -6.5 favorite vs bottom-5 turnover offense; +2.6 pts over Broncos DST.",
        },
      ],
    },
    market: {
      dynasty: [
        { league: "dynasty", player: "Ladd McConkey", pos: "WR", team: "LAC", engineValue: 7420, marketValue: 6410, edge: 1010, tag: "BUY", cite: c("market.json", "dynasty[0]") },
        { league: "dynasty", player: "Bo Nix", pos: "QB", team: "DEN", engineValue: 4950, marketValue: 5620, edge: -670, tag: "SELL", cite: c("market.json", "dynasty[1]") },
        { league: "dynasty", player: "Kenneth Walker III", pos: "RB", team: "SEA", engineValue: 6380, marketValue: 5540, edge: 840, tag: "BUY", cite: c("market.json", "dynasty[2]") },
      ],
      redraft: [
        { league: "redraft", player: "Jonnu Smith", pos: "TE", team: "MIA", engineValue: 13.2, marketValue: 9.8, edge: 3.4, tag: "BUY", cite: c("market.json", "redraft[0]") },
        { league: "redraft", player: "Rico Dowdle", pos: "RB", team: "DAL", engineValue: 12.1, marketValue: 14.0, edge: -1.9, tag: "SELL", cite: c("market.json", "redraft[1]") },
      ],
    },
    rivals: [
      {
        league: "dynasty",
        manager: "Pine Ridge Rebuild",
        record: "3-8",
        faabLeft: 62,
        tendency: "Prefers picks and under-24 QBs; sells RBs over age 24 at slight discount.",
        needs: ["QB2", "2027 Picks"],
        surplus: ["RB"],
        tradeCount: 9,
        cite: c("rivals.json", "dynasty.pine_ridge"),
      },
      {
        league: "dynasty",
        manager: "Bayou Bandits",
        record: "4-7",
        faabLeft: 14,
        tendency: "Consolidation-averse; values 2-for-1 starter volume when roster is thin.",
        needs: ["QB", "TE"],
        surplus: ["WR"],
        tradeCount: 5,
        cite: c("rivals.json", "dynasty.bayou_bandits"),
      },
      {
        league: "redraft",
        manager: "Summit Falcons",
        record: "8-3",
        faabLeft: 19,
        tendency: "Aggressive streaming DST/TE bidder; clusters FAAB around multiples of $5.",
        needs: ["RB depth"],
        surplus: ["WR"],
        tradeCount: 2,
        cite: c("rivals.json", "redraft.summit_falcons"),
      },
    ],
  };
}

export function writeDemoData(dir = DATA_DIR): EngineSnapshot {
  mkdirSync(dir, { recursive: true });
  const snap = buildDemoSnapshot();
  writeFileSync(resolve(dir, "snapshot.json"), JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}
