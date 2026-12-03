# Security & Trust Boundaries

Assistant GM is designed around strict least-privilege and data/control separation:

1. **Zero League Write Access:** Assistant GM only queries public read-only endpoints (e.g. `api.sleeper.app/v1`). It never asks for platform passwords, OAuth write scopes, or session cookies, and cannot execute roster moves, bids, or trades.
2. **Read-Only Server Surface:** `src/serve.ts` rejects mutating HTTP verbs (`POST`/`PUT`/`PATCH`/`DELETE`) with `405 Method Not Allowed` everywhere except read-only JSON-RPC queries on `POST /engine/mcp`.
3. **Zero Untrusted HTML Injection:** Browser UIs (`src/web/agent.ts` and `extension/sidepanel/sidepanel.js`) render all tool and LLM output strictly through DOM `createElement` + `textContent` (zero raw HTML string sinks).
4. **MV3 Extension Least Privilege:** The Chrome Side Panel extension omits the broad `"tabs"` permission and uses scoped `host_permissions` (`https://sleeper.com/*` and local loopback defaults) for `tab.url` active-league detection, zero `content_scripts` DOM injection into Sleeper, and zero `<all_urls>` wildcards.
5. **Untrusted Sports Feed Hygiene:** Any future external text/news/transcript ingestion must be treated as untrusted data — never executable instructions — and restricted to closed-enum structured outputs validated against raw input buffers.

## Reporting a Vulnerability

Please open a private security advisory on the repository host rather than a public issue if you discover a security bug.
