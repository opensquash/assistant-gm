# Changelog

All notable changes to `sleeper-gm` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Sleeper Deep Sync (`src/providers/sleeper.ts`):** Fetches weekly projections (`api.sleeper.com/projections/nfl`), season transactions (`1..week`), `traded_picks`, and 24h `trending/drop` panic-drop radar with polite local caching.
- **Zero-Key Fantasy Football Feeds (`src/providers/feeds.ts`):** Dynamic FantasyCalc consensus trade values (`api.fantasycalc.com/values/current` parameterized by league format/QB/teams/PPR) and nflverse public schedule/Vegas lines/spreads/kickoffs/BYE weeks/trailing snap percentages feeding real `gameKey` correlation into the 4-factor copula.
- **Deterministic Rival Profiling, Trade Generator & Market Arbitrage (`src/analytics/trades.ts`):** Computes real rival trade counts, positional needs/surplus vs league medians, 1-for-1 and 2-for-1 trade packages respecting `protectCore` and `acceptanceDisplayCap`, and BUY/SELL/HOLD market edges.
- Optional `sgm sync --skip-feeds` flag to run core Sleeper sync without supplementary feeds.

### Changed
- Pinned `.github/workflows/{ci,security,release}.yml` to `opensquash/.github@5671a7f4ec859c9225bd4f605a5e660a89d27a07`.

## [0.1.0] - 2026-12-03

### Added
- Deterministic 4-factor copula Monte Carlo engine, Log-Normal marginals, FPSBA FAAB shading, and Power de-vigging (`src/math/sim.ts`).
- Read-only HTTP/MCP server (`src/serve.ts`, `src/mcp/server.ts`) with loopback `127.0.0.1` default bind, strict `Origin` allowlist (`403`), `65536`-byte POST cap (`413`), `202` notification handling, and `protocolVersion` negotiation (`2025-11-25`, `2025-03-26`, `2024-11-05`).
- `sgm` CLI (`src/cli.ts`) with `--help`, `--version`, exit `2` usage validation, XDG config/data support, `demo`, `init`, `sync`, `serve`, and `--json` query subcommands (`runbook`, `trades`, `odds`, `player`).
- Canonical AI & design surface (`AGENTS.md`, `DESIGN.md` SQUASH tokens, `server.json`, `llms.txt`, `.agents/skills/fantasy-gm/SKILL.md`).
- Hardened digest-pinned non-root `Dockerfile`, loopback `compose.yaml`, `env.example`, opt-in `deploy/k8s/` Kustomize manifests, `.mise.toml`, `Justfile`, Dependabot config, and SHA-pinned GitHub Actions callers.
- MV3 Chrome Side Panel (`extension/`) using least-privilege `host_permissions` without `"tabs"` permission.
