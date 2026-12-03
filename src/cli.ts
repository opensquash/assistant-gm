#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONFIG_DIR, DATA_DIR, DEFAULT_HOST, DEFAULT_PORT, ROOT_DIR } from "./config.ts";
import { writeDemoData } from "./demo.ts";
import { callMcpTool } from "./mcp/tools.ts";
import { discoverUserLeagues, syncSleeper } from "./providers/sleeper.ts";
import { startServer } from "./serve.ts";

function getPackageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, "package.json"), "utf8")) as { version?: string };
    return pkg.version || "0.1.0";
  } catch {
    return "0.1.0";
  }
}

function usageText(): string {
  return `Sleeper GM (sgm) — Cited, Local-First Fantasy Football Sleeper GM

Usage:
  sgm <command> [options]

Commands:
  demo                                  Generate synthetic multi-league demo snapshot
  init --handle <user> [--season <yr>]  Auto-discover Sleeper leagues into config/leagues.json
  sync                                  Sync live public Sleeper data + run Monte Carlo & FAAB math
  serve                                 Start read-only Playbook + /engine/mcp server (HOST=${DEFAULT_HOST} PORT=${DEFAULT_PORT})
  runbook [--league <key>] [--json]     Show prioritized GM runbook
  trades [--league <key>] [--json]      Show ranked trade packages
  odds [--league <key>] [--json]        Show season & matchup odds
  player --query <q> [--league <key>] [--json]
                                        Look up player projections, Vegas context, and citations

Global Options:
  -h, --help                            Show this help message and exit 0
  -v, --version                         Show version and exit 0
  --json                                Output structured JSON on supported commands`;
}

interface ParsedFlags {
  values: Record<string, string>;
  booleans: Set<string>;
  positionals: string[];
}

function parseCommandArgs(
  args: string[],
  valueFlags: ReadonlySet<string>,
  boolFlags: ReadonlySet<string>,
): { ok: true; parsed: ParsedFlags } | { ok: false; error: string } {
  const values: Record<string, string> = {};
  const booleans = new Set<string>();
  const positionals: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "-h" || arg === "--help") {
      booleans.add("help");
      continue;
    }
    if (arg === "-v" || arg === "--version") {
      booleans.add("version");
      continue;
    }
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      const name = eqIdx >= 0 ? arg.slice(2, eqIdx) : arg.slice(2);
      if (boolFlags.has(name)) {
        if (eqIdx >= 0) return { ok: false, error: `Flag --${name} does not take a value` };
        booleans.add(name);
        continue;
      }
      if (valueFlags.has(name)) {
        const val = eqIdx >= 0 ? arg.slice(eqIdx + 1) : args[++i];
        if (val === undefined || (eqIdx < 0 && val.startsWith("--"))) {
          return { ok: false, error: `Flag --${name} requires a value` };
        }
        values[name] = val;
        continue;
      }
      return { ok: false, error: `Unknown flag: --${name}` };
    }
    if (arg.startsWith("-") && arg.length > 1) {
      return { ok: false, error: `Unknown flag: ${arg}` };
    }
    positionals.push(arg);
  }

  return { ok: true, parsed: { values, booleans, positionals } };
}

function failUsage(msg: string): never {
  process.stderr.write(`sgm: ${msg}\n`);
  process.exit(2);
}

const rawArgs = process.argv.slice(2);
const first = rawArgs[0];

if (!first || first === "help" || first === "--help" || first === "-h") {
  if (rawArgs.length > 1 && first === "help") {
    failUsage(`Unknown help argument: ${rawArgs[1]}`);
  }
  console.log(usageText());
  process.exit(0);
}

if (first === "--version" || first === "-v") {
  if (rawArgs.length > 1) {
    failUsage(`Unexpected argument after ${first}: ${rawArgs[1]}`);
  }
  console.log(`sgm v${getPackageVersion()}`);
  process.exit(0);
}

const cmd = first;
const cmdArgs = rawArgs.slice(1);

if (cmd === "demo") {
  const res = parseCommandArgs(cmdArgs, new Set(), new Set(["json"]));
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log(usageText());
    process.exit(0);
  }
  if (res.parsed.positionals.length > 0) {
    failUsage(`Unexpected positional argument for demo: ${res.parsed.positionals[0]}`);
  }
  const snap = writeDemoData(DATA_DIR);
  if (res.parsed.booleans.has("json")) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dataDir: DATA_DIR,
          leagues: snap.leagues.length,
          season: snap.season,
          week: snap.week,
          stamp: snap.stamp,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `Sleeper GM: wrote synthetic demo snapshot (${snap.leagues.length} leagues, Wk ${snap.week}) to ${DATA_DIR}/snapshot.json`,
    );
  }
  process.exit(0);
}

if (cmd === "init") {
  const res = parseCommandArgs(cmdArgs, new Set(["handle", "season"]), new Set(["json"]));
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log("Usage: sgm init --handle <sleeper_username> [--season 2026] [--json]");
    process.exit(0);
  }
  if (res.parsed.positionals.length > 0) {
    failUsage(`Unexpected positional argument for init: ${res.parsed.positionals[0]}`);
  }
  const handle = res.parsed.values.handle?.trim();
  if (!handle) {
    failUsage("Missing required --handle <sleeper_username>. Usage: sgm init --handle <sleeper_username> [--season 2026]");
  }
  const seasonRaw = res.parsed.values.season;
  let season = new Date().getFullYear();
  if (seasonRaw !== undefined) {
    if (!/^\d{4}$/.test(seasonRaw.trim())) {
      failUsage(`Invalid --season value "${seasonRaw}" (expected 4-digit year)`);
    }
    season = Number(seasonRaw.trim());
  }
  try {
    const leagues = await discoverUserLeagues(handle, season);
    mkdirSync(CONFIG_DIR, { recursive: true });
    const out = resolve(CONFIG_DIR, "leagues.json");
    writeFileSync(out, JSON.stringify(leagues, null, 2) + "\n", "utf8");
    if (res.parsed.booleans.has("json")) {
      console.log(JSON.stringify({ ok: true, out, owner: leagues.owner, leagues: leagues.leagues.length }, null, 2));
    } else {
      console.log(
        `Sleeper GM: discovered ${leagues.leagues.length} Sleeper league(s) for @${leagues.owner.handle} -> ${out}`,
      );
    }
    process.exit(0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`sgm init failed: ${msg}\n`);
    process.exit(1);
  }
}

if (cmd === "sync") {
  const res = parseCommandArgs(cmdArgs, new Set(), new Set(["json", "skip-feeds"]));
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log("Usage: sgm sync [--skip-feeds] [--json]");
    process.exit(0);
  }
  if (res.parsed.positionals.length > 0) {
    failUsage(`Unexpected positional argument for sync: ${res.parsed.positionals[0]}`);
  }
  try {
    const snap = await syncSleeper(DATA_DIR, { skipFeeds: res.parsed.booleans.has("skip-feeds") });
    if (res.parsed.booleans.has("json")) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            dataDir: DATA_DIR,
            leagues: snap.leagues.length,
            season: snap.season,
            week: snap.week,
            stamp: snap.stamp,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Sleeper GM: synced ${snap.leagues.length} Sleeper league(s) (Season ${snap.season} Wk ${snap.week}) -> ${DATA_DIR}/snapshot.json`,
      );
    }
    process.exit(0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`sgm sync failed: ${msg}\n`);
    process.exit(1);
  }
}

if (cmd === "serve") {
  const res = parseCommandArgs(cmdArgs, new Set(), new Set());
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log("Usage: sgm serve");
    process.exit(0);
  }
  if (res.parsed.positionals.length > 0) {
    failUsage(`Unexpected positional argument for serve: ${res.parsed.positionals[0]}`);
  }
  startServer(DEFAULT_PORT, DATA_DIR, DEFAULT_HOST);
} else if (cmd === "runbook" || cmd === "trades" || cmd === "odds") {
  const res = parseCommandArgs(cmdArgs, new Set(["league"]), new Set(["json"]));
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log(`Usage: sgm ${cmd} [--league <key>] [--json]`);
    process.exit(0);
  }
  if (res.parsed.positionals.length > 0) {
    failUsage(`Unexpected positional argument for ${cmd}: ${res.parsed.positionals[0]}`);
  }
  const league = res.parsed.values.league;
  const result = callMcpTool(cmd, league ? { league } : {}, DATA_DIR);
  if (res.parsed.booleans.has("json")) {
    console.log(JSON.stringify(result.structuredContent, null, 2));
  } else {
    console.log(result.content.map((c) => c.text).join("\n"));
  }
  process.exit(result.isError ? 1 : 0);
} else if (cmd === "player") {
  const res = parseCommandArgs(cmdArgs, new Set(["query", "league"]), new Set(["json"]));
  if (!res.ok) failUsage(res.error);
  if (res.parsed.booleans.has("help")) {
    console.log("Usage: sgm player --query <player_or_team> [--league <key>] [--json]");
    process.exit(0);
  }
  if (res.parsed.positionals.length > 1) {
    failUsage(`Unexpected extra positional arguments for player: ${res.parsed.positionals.slice(1).join(" ")}`);
  }
  const query = (res.parsed.values.query ?? res.parsed.positionals[0] ?? "").trim();
  if (!query) {
    failUsage("Missing required --query <player_or_team>. Usage: sgm player --query <name> [--league <key>] [--json]");
  }
  const league = res.parsed.values.league;
  const result = callMcpTool("player", { query, ...(league ? { league } : {}) }, DATA_DIR);
  if (res.parsed.booleans.has("json")) {
    console.log(JSON.stringify(result.structuredContent, null, 2));
  } else {
    console.log(result.content.map((c) => c.text).join("\n"));
  }
  process.exit(result.isError ? 1 : 0);
} else {
  failUsage(`Unknown command: ${cmd}. Run 'sgm --help' for usage.`);
}
