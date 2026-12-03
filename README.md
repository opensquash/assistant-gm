# Sleeper GM (`sgm`)

**Your cited, local-first fantasy football Sleeper GM.**

A zero-runtime-dependency Bun & TypeScript command center combining **deterministic quantitative math** (4-factor copula Log-Normal Monte Carlo, first-price sealed-bid FAAB auction shading, Power-method odds de-vigging), **read-only cited MCP tools**, a **browser-side Hybrid GM Agent** (offline slash commands + any local/OpenAI-compatible `/v1` LLM), and a **zero-DOM-injection Manifest V3 Chrome Side Panel** for Sleeper.

> **Core Principle:** Separate deterministic math from LLM reasoning. Every projection, matchup win probability, FAAB bid, and trade acceptance estimate is computed deterministically and stamped with `[file#path@stamp]`. Your LLM queries **Sleeper GM** through 6 read-only MCP tools — it **cannot hallucinate stats or secretly mutate your league**.

---

## Quick Start

### Option A — 5-Second Demo (Zero Config, Zero `npm install`)
```bash
bun run demo
bun run serve
# Open http://127.0.0.1:31345/playbook
```

### Option B — Live Public Sleeper + Fantasy Football Feeds (Zero API Keys)
```bash
# 1. Auto-discover your Sleeper leagues into gitignored config/leagues.json
bun src/cli.ts init --handle <your_sleeper_username>

# 2. Customize your untouchable core & GM horizon (optional)
cp config/strategy.example.json config/strategy.json

# 3. Sync live Sleeper rosters, matchups, weekly projections, transactions, traded picks,
#    24h trending adds/drops, FantasyCalc consensus values & nflverse Vegas/schedule/snaps
bun run sync
# (Pass `bun src/cli.ts sync --skip-feeds` to sync core Sleeper endpoints only)

# 4. Launch Playbook UI + /engine/mcp
bun run serve
```

Open **`http://127.0.0.1:31345/playbook`**:
- **Instant Deterministic Slash Commands** (works 100% offline): `/runbook`, `/trades`, `/odds`, `/market`, `/player Allen`, `/rival Pine Ridge`.
- **Hybrid Browser Agent:** Point `LLM Endpoint` (or `LLM_BASE_URL`) at any CORS-enabled OpenAI-compatible `/v1` server (`llama-server`, Ollama, vLLM). The browser runs a bounded 4-round tool-calling loop over `/engine/mcp` while the server stays 100% deterministic.
- **Quick Player Search:** Press `Ctrl+K` / `Cmd+K` anywhere on `/playbook`.

---

## Architecture

```
config/leagues.json   ──┐   bun src/cli.ts sync (public Sleeper API, 24h player cache)
config/strategy.json  ──┼──▶ src/math/sim.ts (4-factor copula Log-Normal MC + FPSBA FAAB)
data/snapshot.json    ──┘          │
                                   ▼
                        bun src/cli.ts serve (Zero-Dep, Read-Only HTTP)
                        ├── GET  /playbook             (Matchup Hero, P0/P1 gate, 5 ARIA tabs, Agent rail)
                        ├── POST /engine/mcp           (6 cited read-only JSON-RPC 2.0 tools)
                        ├── GET  /engine/api           (League & endpoint discovery)
                        ├── GET  /engine/strategy.json (GM posture, core untouchables, acceptance cap)
                        └── GET  /healthz              (Liveness probe)
                                   ▲
          ┌────────────────────────┼────────────────────────┐
          │                        │                        │
 Browser Hybrid Agent     scripts/mcp-stdio.ts       MV3 Chrome Side Panel
(local LLM /v1 + /mcp)  (Antigravity/Claude/Cursor) (side-by-side on Sleeper)
```

---

## Quantitative Engine Highlights ([`src/math/sim.ts`](src/math/sim.ts))

- **Mean-Preserving Skewed Log-Normal Marginals:** Replaces naive truncated Gaussians (`max(0, N(mu, sd))`, which bias simulated means upward and hide spike-week tails) with exact moment-matched zero-inflated Log-Normal draws.
- **Seeded 4-Factor Latent Copula:** Models shared `game` (shootout/weather), `teamPass`, `teamRush` (with `-0.15` pass/rush script offset), and `own` factors — capturing `QB-WR` / `QB-TE` positive stacking and cross-lineup hedge/block covariance while keeping deterministic Common Random Numbers (`mulberry32`).
- **First-Price Sealed-Bid FAAB Optimizer:** Maximizes expected surplus `(ΔP(title) - λ·b) · P(win | b)` over discrete bids `0..myBudget`, factoring in rival remaining FAAB caps, Sleeper 24h trending velocity, and human round-number focal points (`$5/$10/$15/$20/$25`) so bids naturally step `$1` above crowded clusters (`$21` over `$20`).
- **Power-Method De-Vigging:** Implements Clarke, Kovalchik & Ingram (2017) `devigPower()` (`sum((1/odds)^k) = 1`) for favorite-longshot-aware sportsbook implied probabilities.

---

## Connect to Antigravity, Claude Code, or Cursor (MCP)

Use the included zero-dep stdio bridge (routes to live `SGM_URL/engine/mcp` when running, with transparent local `DATA_DIR` fallback):

```json
{
  "mcpServers": {
    "sleeper-gm": {
      "command": "bun",
      "args": ["scripts/mcp-stdio.ts"],
      "env": {
        "SGM_URL": "http://localhost:31345"
      }
    }
  }
}
```

Canonical AI surface files at the repository root include [AGENTS.md](AGENTS.md), [DESIGN.md](DESIGN.md), [server.json](server.json), [llms.txt](llms.txt), and [.agents/skills/fantasy-gm/SKILL.md](.agents/skills/fantasy-gm/SKILL.md).

### CLI Query Subcommands

```bash
bun src/cli.ts --help
bun src/cli.ts --version
bun src/cli.ts runbook --json
bun src/cli.ts trades --league dynasty --json
bun src/cli.ts odds --json
bun src/cli.ts player --query Allen --json
```

---

## Load the Chrome MV3 Side Panel (Beside Sleeper)

1. Run `bun run demo && bun run serve` (or `bun run sync && bun run serve`).
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `./extension`.
3. Open Sleeper (`https://sleeper.com`), click **Sleeper GM** in the toolbar (or press `Alt+Shift+F`).
4. Auto-detects the active Sleeper league from the tab URL with **zero DOM injection** into Sleeper. Highlight any player name anywhere and right-click → **Scout "..." in Sleeper GM**.

---

## Self-Hosting & Operator Docs

- **Local Container Stack:** Hardened loopback-bound [compose.yaml](compose.yaml), digest-pinned non-root [Dockerfile](Dockerfile), and [env.example](env.example).
- **Kubernetes (Opt-In):** Kustomize manifests under [deploy/k8s/](deploy/k8s/kustomization.yaml).
- **Architecture & Runbooks:** See [ARCHITECTURE.md](ARCHITECTURE.md), [docs/architecture.md](docs/architecture.md), and [docs/runbooks/operations.md](docs/runbooks/operations.md).

---

## Testing & Verification

```bash
bun run typecheck
bun test
```

Includes:
- `tests/math.test.ts`: seeded reproducibility, Log-Normal mean preservation, QB-WR positive correlation in 4-factor copula, Power de-vigging, FPSBA focal-point shading, and offline Sleeper snapshot transformer.
- `tests/engine.test.ts`: MCP `initialize`/`tools/list`/`tools/call` across all 6 cited tools, HTTP endpoints, `Origin` allowlist & body-cap hardening, 405 read-only enforcement, zero bare npm imports in `src/`, and MV3 extension manifest + PNG IHDR + CSP/DOM hygiene.
- `tests/no-leaks.test.ts`: automated air-gap scanner ensuring personal credentials/handles never enter the public repo.

---

## Roadmap

- [ ] Optional `nflverse` `ff_opportunity` & WOPR CSV ingestion + walk-forward Ridge residual stacker
- [ ] Conformalized Quantile Regression (CQR) + Adaptive Conformal Inference (ACI) weekly calibration bands
- [ ] Local append-only `memory/offers.jsonl` trade-outcome ledger for hierarchical acceptance modeling
- [ ] ESPN & Yahoo read-only provider adapters alongside Sleeper

See [ARCHITECTURE.md](ARCHITECTURE.md), [docs/architecture.md](docs/architecture.md), [docs/runbooks/operations.md](docs/runbooks/operations.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
