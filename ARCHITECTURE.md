# Architecture — Assistant GM (`agm`)

Assistant GM separates **deterministic quantitative computation** from **client-side LLM reasoning** across two strict planes. For deep mathematical equations (4-factor latent copula, Log-Normal marginals, FPSBA FAAB shading, Power de-vigging), see [docs/architecture.md](docs/architecture.md).

## Request Path & Trust Boundaries

```text
  config/leagues.json (gitignored)  ──┐
  config/strategy.json (gitignored) ──┼──▶ src/cli.ts (demo | init | sync)
  Public Sleeper API (read-only)    ──┘         │ writes immutable snapshot
                                                ▼
                                        data/snapshot.json
                                                │
                                                ▼
  Browser Hybrid Agent ──┐       src/serve.ts (127.0.0.1:31345, zero node_modules)
  MV3 Chrome Side Panel ─┼──▶ POST /engine/mcp (strict Origin allowlist, 64KB cap)
  scripts/mcp-stdio.ts ──┘       ├── GET /healthz         (200 JSON)
                                 ├── GET /playbook        (SSR Playbook HTML)
                                 ├── GET /engine/api      (discovery JSON)
                                 └── GET /engine/*        (read-only assets/data)
```

## Security & Isolation Boundaries

1. **Zero Runtime Dependencies (`src/`):** Runtime modules under `src/` and `scripts/` use only Bun built-ins and `node:*` standard library modules (`package.json` `"dependencies"` is empty).
2. **Loopback & DNS-Rebinding Defense:** `src/serve.ts` binds `HOST || "127.0.0.1"` by default, enforces an explicit `Origin` allowlist (`http://127.0.0.1[:port]`, `http://localhost[:port]`, `http://[::1][:port]`, `chrome-extension://*`, or absent `Origin` for CLI/stdio), rejects untrusted origins with `403`, caps POST bodies at `65536` bytes (`413`), and returns `202` empty body on JSON-RPC notifications.
3. **Read-Only Server Surface:** Non-`GET`/`HEAD` requests outside `POST|OPTIONS /engine/mcp` fail closed with `405 Method Not Allowed`. No server-side LLM calls or league write mutations exist.
4. **MV3 Least Privilege:** `extension/manifest.json` omits broad `"tabs"` permission and scopes `tab.url` matching to `host_permissions` (`https://sleeper.com/*` and localhost defaults) with zero DOM injection.
5. **Operator Docs:** See [docs/runbooks/operations.md](docs/runbooks/operations.md) for deployment, hardening, backup/restore, and troubleshooting.
