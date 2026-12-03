# Contributing to Assistant GM

Thanks for helping build a deterministic, cited, open-source Assistant GM!

## Core Engineering Invariants

1. **Zero Runtime Dependencies (`src/`):** Runtime code under `src/` imports only Bun built-ins and `node:*` standard library modules so the Docker image ships without `node_modules` and boots in milliseconds.
2. **Read-Only HTTP Boundary:** `src/serve.ts` never mutates league state or calls external APIs during HTTP requests. Only `POST /engine/mcp` accepts `POST` (read-only JSON-RPC queries); all other non-GET/HEAD requests return `405 Method Not Allowed`.
3. **Zero Server-Side LLM Calls:** The server stays 100% deterministic. Natural-language tool-calling loops run client-side (browser Hybrid Agent, MV3 Side Panel, or external MCP host) over `/engine/mcp`.
4. **Every Number Is Cited:** Every projection, probability, and bid surfaced via MCP carries a `[file#path@stamp]` provenance citation.
5. **No Personal Data or Secrets:** Keep your personal `config/leagues.json`, `config/strategy.json`, and `data/` gitignored. Never commit API keys, league IDs, or private handles.

## Running Checks Before Opening a PR

```bash
bun run demo
bun test
bun run typecheck   # when devDependencies are installed
```
