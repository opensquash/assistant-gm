# Operations Runbook — Assistant GM (`agm`)

## 1. ASCII Request Path

```text
  Client (Browser / MV3 Side Panel / MCP Host)
        │
        ▼
  http://127.0.0.1:31345  (or container HOST=0.0.0.0:31345 behind loopback port publish)
        ├── GET  /healthz              -> 200 {"ok":true,"name":"assistant-gm","readOnly":true}
        ├── GET  /playbook             -> 200 SSR Playbook + client-side Hybrid Agent
        ├── POST /engine/mcp           -> Origin check (403) -> 64KB cap (413) -> JSON-RPC 2.0
        └── *    other mutating verbs  -> 405 Method Not Allowed
```

## 2. Deployment Modes

### Local Bun Runtime
```bash
bun run demo
bun run serve
# Verify:
curl -fsS http://127.0.0.1:31345/healthz
```

### Hardened Docker / Compose
```bash
cp env.example .env
docker compose up -d --build
curl -fsS http://127.0.0.1:31345/healthz
```

### Opt-In Kubernetes (Kustomize)
```bash
kubectl apply -k deploy/k8s
kubectl rollout status deployment/assistant-gm
```

## 3. Security Hardening Summary
- **Loopback by default:** `HOST` defaults to `127.0.0.1`; containers explicitly set `HOST=0.0.0.0` while `compose.yaml` publishes `127.0.0.1:31345:31345`.
- **Container privileges:** Non-root numeric `1000:1000`, `read_only: true` / `readOnlyRootFilesystem: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `/tmp` tmpfs/`emptyDir`.
- **DNS rebinding defense:** `/engine/mcp` rejects untrusted `Origin` headers with `403 Forbidden` and caps POST bodies at `65536` bytes (`413`).

## 4. Backup & Tested Restore
State consists of gitignored config files (`config/leagues.json`, `config/strategy.json`) and generated snapshot data (`data/snapshot.json`).

```bash
# Backup
tar -czf assistant-gm-backup.tar.gz config/leagues.json config/strategy.json data/snapshot.json

# Tested restore into staging directory
mkdir -p /tmp/agm-restore-test
tar -xzf assistant-gm-backup.tar.gz -C /tmp/agm-restore-test
DATA_DIR=/tmp/agm-restore-test/data FANTASY_CONFIG_DIR=/tmp/agm-restore-test/config bun run src/cli.ts runbook --json | head -n 5
```

## 5. Upgrade Procedure
1. Pull updated release tag or image digest (`docker.io/oven/bun` base digest pinned in `Dockerfile`).
2. Run `bun install --frozen-lockfile && bun run typecheck && bun test`.
3. Re-run `bun run sync` (or `bun run demo`) to refresh `data/snapshot.json` against the latest schema.

## 6. Symptom -> Look-At Table

| Symptom | Likely Cause | Look At / Command |
|---|---|---|
| `403 Forbidden` on `POST /engine/mcp` | Untrusted browser `Origin` or `"null"` origin | Check `Origin` header vs `isTrustedOrigin` in `src/serve.ts` |
| `413 Payload Too Large` | POST body or `Content-Length` > `65536` bytes | Inspect caller payload size against `MAX_MCP_BODY_BYTES` |
| `agm sync` exits `1` with placeholder ID error | `config/leagues.json` missing or still has `0000000000000000001` | Run `agm init --handle <sleeper_username>` or `agm demo` |
| Side panel fails to connect | Server not running on `127.0.0.1:31345` | Check `curl -fsS http://127.0.0.1:31345/healthz` and extension settings |
| `bun run typecheck` fails | Dependencies not installed offline/frozen | Run `bun install --frozen-lockfile` |
