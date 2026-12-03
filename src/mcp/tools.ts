import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DATA_DIR, loadStrategy } from "../config.ts";
import { buildDemoSnapshot } from "../demo.ts";
import type { EngineSnapshot, LineupSlot } from "../types.ts";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolResult {
  content: { type: "text"; text: string }[];
  structuredContent: unknown;
  isError?: boolean;
}

export function loadSnapshot(dir = DATA_DIR): EngineSnapshot {
  const path = resolve(dir, "snapshot.json");
  if (existsSync(path)) {
    return JSON.parse(readFileSync(path, "utf8")) as EngineSnapshot;
  }
  return buildDemoSnapshot();
}

export const TOOL_DEFS: McpToolDef[] = [
  {
    name: "runbook",
    description: "Deterministic prioritized GM runbook (P0/P1 open swaps + P2 trade/waiver actions) with kickoff locks and cited impacts.",
    inputSchema: {
      type: "object",
      properties: { league: { type: "string", description: "Optional league key (e.g. dynasty, redraft)" } },
      additionalProperties: false,
    },
  },
  {
    name: "trades",
    description: "Ranked fair trade packages with delta title probability, calibrated acceptance odds (capped at 85%+), and copy-ready pitches.",
    inputSchema: {
      type: "object",
      properties: { league: { type: "string", description: "Optional league key" } },
      additionalProperties: false,
    },
  },
  {
    name: "rival",
    description: "Rival manager dossier: record, remaining FAAB, roster needs/surplus, and trading tendencies.",
    inputSchema: {
      type: "object",
      properties: {
        league: { type: "string", description: "League key" },
        manager: { type: "string", description: "Manager or team name substring" },
      },
      required: ["manager"],
      additionalProperties: false,
    },
  },
  {
    name: "market",
    description: "Engine vs market value inefficiencies (BUY/SELL/HOLD) and FAAB waiver targets.",
    inputSchema: {
      type: "object",
      properties: { league: { type: "string", description: "Optional league key" } },
      additionalProperties: false,
    },
  },
  {
    name: "odds",
    description: "Season playoff, bye, and championship probabilities plus current-week matchup win odds (set vs optimal).",
    inputSchema: {
      type: "object",
      properties: { league: { type: "string", description: "Optional league key" } },
      additionalProperties: false,
    },
  },
  {
    name: "player",
    description: "Player lookup across rosters, bench, waivers, and market with floor/mean/ceiling, Vegas context, WOPR, and citations.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Player name or team substring" },
        league: { type: "string", description: "Optional league key" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

function capAccept(raw: number, cap: number): string {
  return raw >= cap ? `${Math.round(cap * 100)}%+` : `${Math.round(raw * 100)}%`;
}

export function callMcpTool(name: string, args: Record<string, unknown> = {}, dir = DATA_DIR): McpToolResult {
  const snap = loadSnapshot(dir);
  const strat = loadStrategy();
  const cap = strat.gmStyle.acceptanceDisplayCap ?? 0.85;
  const lgFilter = typeof args.league === "string" && args.league.trim() ? args.league.trim().toLowerCase() : undefined;

  if (name === "runbook") {
    const open = snap.runbook.open.filter((a) => !lgFilter || a.league === lgFilter);
    const later = snap.runbook.later.filter((a) => !lgFilter || a.league === lgFilter);
    const lines = [
      `Runbook (${snap.season} Wk ${snap.week} · Next Lock: ${snap.runbook.nextLock.display})`,
      ...open.map((a) => `P${a.pri} [${a.league}] ${a.title} — ${a.impact.display} ${a.impact.cite} | ${a.why}`),
      ...later.map((a) => `P${a.pri} [${a.league}] ${a.title} — ${a.impact.display} ${a.impact.cite} | ${a.why}`),
    ];
    if (!open.length && !later.length) lines.push("All clear — lineups optimal.");
    return {
      content: [{ type: "text", text: lines.join("\n") }],
      structuredContent: { open, later, nextLock: snap.runbook.nextLock, stamp: snap.stamp },
    };
  }

  if (name === "trades") {
    const leagues = Object.values(snap.trades)
      .filter((L) => !lgFilter || L.league === lgFilter)
      .map((L) => ({
        ...L,
        packages: L.packages.map((p) => ({
          ...p,
          pAccept: { ...p.pAccept, display: capAccept(p.pAccept.raw, cap) },
        })),
      }));
    const lines: string[] = [];
    for (const L of leagues) {
      lines.push(`Trades · ${L.name} (${L.league})${L.deadlinePassed ? " [DEADLINE PASSED]" : ""}`);
      if (!L.packages.length) lines.push("  No active packages.");
      for (const p of L.packages) {
        lines.push(
          `  #${p.rank} w/ ${p.with} (${p.withRecord}): Give ${p.give.join(" + ")} -> Get ${p.get.join(" + ")} | ${p.dTitle.display} ${p.dTitle.cite} | ${p.pAccept.display} accept ${p.pAccept.cite}`,
        );
      }
    }
    return {
      content: [{ type: "text", text: lines.join("\n") }],
      structuredContent: { leagues, stamp: snap.stamp },
    };
  }

  if (name === "rival") {
    const q = String(args.manager ?? "").trim().toLowerCase();
    const matches = snap.rivals.filter(
      (r) => (!lgFilter || r.league === lgFilter) && r.manager.toLowerCase().includes(q),
    );
    if (!matches.length) {
      return {
        content: [{ type: "text", text: `No rival matching "${args.manager ?? ""}". Available: ${snap.rivals.map((r) => `${r.manager} (${r.league})`).join(", ")}` }],
        structuredContent: { matches: [] },
      };
    }
    const text = matches
      .map(
        (r) =>
          `${r.manager} [${r.league}] ${r.record} · FAAB $${r.faabLeft} · ${r.tradeCount} trades ${r.cite}\n  Needs: ${r.needs.join(", ")} | Surplus: ${r.surplus.join(", ")}\n  Tendency: ${r.tendency}`,
      )
      .join("\n\n");
    return { content: [{ type: "text", text }], structuredContent: { matches } };
  }

  if (name === "market") {
    const entries = Object.entries(snap.market).filter(([k]) => !lgFilter || k === lgFilter);
    const lines: string[] = [];
    for (const [k, rows] of entries) {
      lines.push(`Market & Waivers [${k}]`);
      for (const r of rows) {
        lines.push(`  ${r.tag} ${r.player} (${r.pos}, ${r.team}): engine ${r.engineValue} vs market ${r.marketValue} (edge ${r.edge > 0 ? "+" : ""}${r.edge}) ${r.cite}`);
      }
      for (const w of snap.waivers[k] || []) {
        lines.push(`  WAIVER #${w.rank} ${w.player} (${w.pos}, ${w.team}) drop ${w.drop}: bid $${w.bid} (${Math.round(w.winBidProb * 100)}% win) ${w.dTitle.display} ${w.dTitle.cite}`);
      }
    }
    return {
      content: [{ type: "text", text: lines.join("\n") }],
      structuredContent: {
        market: Object.fromEntries(entries),
        waivers: Object.fromEntries(entries.map(([k]) => [k, snap.waivers[k] || []])),
      },
    };
  }

  if (name === "odds") {
    const leagues = snap.leagues.filter((L) => !lgFilter || L.league === lgFilter);
    const lines = leagues.map(
      (L) =>
        `${L.name} (${L.league}) ${L.record} (#${L.rank}/${L.teams}) · Playoffs ${L.playoffProb.display} ${L.playoffProb.cite} · Bye ${L.byeProb.display} ${L.byeProb.cite} · Title ${L.titleProb.display} ${L.titleProb.cite}\n  Wk ${snap.week} vs ${L.matchup.opponent} (${L.matchup.oppRecord}): Set ${L.matchup.setPts.toFixed(1)} (${Math.round(L.matchup.setWinProb * 100)}%) vs Optimal ${L.matchup.optPts.toFixed(1)} (${Math.round(L.matchup.optWinProb * 100)}%) vs Opp ${L.matchup.oppPts.toFixed(1)}`,
    );
    return { content: [{ type: "text", text: lines.join("\n\n") }], structuredContent: { leagues, stamp: snap.stamp } };
  }

  if (name === "player") {
    const q = String(args.query ?? "").trim().toLowerCase();
    const hits: { league: string; bucket: string; slot: LineupSlot }[] = [];
    for (const L of snap.leagues) {
      if (lgFilter && L.league !== lgFilter) continue;
      for (const slot of L.startersSet) {
        if (slot.player.toLowerCase().includes(q) || slot.team.toLowerCase() === q) {
          hits.push({ league: L.league, bucket: "starter", slot });
        }
      }
      for (const slot of L.bench) {
        if (slot.player.toLowerCase().includes(q) || slot.team.toLowerCase() === q) {
          hits.push({ league: L.league, bucket: "bench", slot });
        }
      }
    }
    const waiverHits = Object.entries(snap.waivers)
      .filter(([k]) => !lgFilter || k === lgFilter)
      .flatMap(([k, list]) => list.filter((w) => w.player.toLowerCase().includes(q)).map((w) => ({ league: k, waiver: w })));
    if (!hits.length && !waiverHits.length) {
      return {
        content: [{ type: "text", text: `No player matching "${args.query ?? ""}" in current snapshot.` }],
        structuredContent: { hits: [], waiverHits: [] },
      };
    }
    const lines = [
      ...hits.map(
        (h) =>
          `${h.slot.player} (${h.slot.pos}, ${h.slot.team}) [${h.league}/${h.bucket}:${h.slot.slot}] ${h.slot.opp} · Proj ${h.slot.proj} (floor ${h.slot.floor} / ceil ${h.slot.ceil}) · Vegas O/U ${h.slot.vegasTotal} (${h.slot.spread > 0 ? "+" : ""}${h.slot.spread}) · Status ${h.slot.status}${h.slot.wopr ? ` · WOPR ${h.slot.wopr}` : ""} ${h.slot.cite}`,
      ),
      ...waiverHits.map(
        (w) =>
          `${w.waiver.player} (${w.waiver.pos}, ${w.waiver.team}) [${w.league}/waiver #${w.waiver.rank}] Proj ${w.waiver.proj} · Suggested FAAB $${w.waiver.bid} · ${w.waiver.dTitle.display} ${w.waiver.dTitle.cite}`,
      ),
    ];
    return { content: [{ type: "text", text: lines.join("\n") }], structuredContent: { hits, waiverHits } };
  }

  return {
    isError: true,
    content: [{ type: "text", text: `Unknown tool: ${name}` }],
    structuredContent: { error: `Unknown tool: ${name}` },
  };
}
