# AGENTS.md — Assistant GM (`agm`)

Tool-agnostic instructions for coding agents and contributors working in `assistant-gm`.

## Project Identity
- **Package / CLI:** `assistant-gm` (`bin`: `agm` -> `./src/cli.ts`), Bun + TypeScript, MIT license.
- **Purpose:** Deterministic fantasy football quantitative engine (4-factor copula Monte Carlo, FPSBA FAAB shading, Power de-vigging), read-only HTTP + MCP server, hybrid browser UI, and MV3 Chrome Side Panel.

## Core Engineering Invariants
1. **Zero Runtime Dependencies (`src/`):** Code under `src/` must import only Bun built-ins and `node:*` standard library modules (`package.json` `"dependencies"` stays empty) so containers run without `node_modules`.
2. **Read-Only HTTP & MCP Boundary:** `src/serve.ts` is strictly read-only. Never add state-mutating `POST`/`PUT`/`DELETE`/`PATCH` routes; only `POST /engine/mcp` (read-only JSON-RPC 2.0 queries) accepts `POST`. Default bind is `HOST || "127.0.0.1"`, with strict loopback/`chrome-extension://` `Origin` allowlist (`403` otherwise), `65536`-byte POST cap (`413`), and `202` empty body on notifications.
3. **Zero Server-Side LLM Calls:** `src/serve.ts` stays 100% deterministic. LLM tool-calling loops run client-side (browser Hybrid Agent, MV3 Side Panel, or external MCP host) against an operator-configured OpenAI-compatible `/v1` endpoint.
4. **Cited Outputs & Strategy Caps:** Every numeric projection, probability, and bid surfaced via MCP carries a `[file#path@stamp]` citation. Respect `config/strategy.json` (`acceptanceDisplayCap`, protected core/picks).
5. **No Secrets or Personal League Data in Git:** Keep real league configs and secrets in gitignored `config/leagues.json`, `config/strategy.json`, `.env*`, and `data/`. Commit only synthetic `config/*.example.json`.

## Essential Commands
```bash
bun run demo                    # Generate synthetic multi-league snapshot
bun run serve                   # Start read-only Playbook + /engine/mcp on 127.0.0.1:31345
bun run typecheck               # Run tsc --noEmit via bun x --bun --no-install
bun test                        # Run math, engine/HTTP/MCP/MV3, and leak tests
bun run src/cli.ts --help       # Inspect agm CLI subcommands (runbook, trades, odds, player --json)
```

## Canonical AI & Design Surface
- `AGENTS.md` (this file, <= 120 lines) — canonical contributor/agent rules.
- `.agents/skills/fantasy-gm/SKILL.md` — consumer skill for the 6 read-only MCP tools.
- `DESIGN.md` — SQUASH dark lime-gold tokens (`#D4FA00` / `#0F0F0F` / `#1A1A1A` / `#2A2A2A`).
- `server.json` — MCP registry metadata (`2025-12-11` schema).
- `llms.txt` — deterministic lexicographically sorted index of docs and entrypoints.
- **Prohibited shims:** Never add `CLAUDE.md`, `.github/copilot-instructions.md`, `.agents/plugins/`, `.agents/rules/`, `.claude/`, `.jules/`, `.gemini-kit/`, or `.squish-checks/`.

## Verification Before Finishing
- Run `bun run typecheck`, `bun test`, and `bun run demo`.
- Keep `AGENTS.md` <= 120 lines and `llms.txt` sorted in sync with repository files.
