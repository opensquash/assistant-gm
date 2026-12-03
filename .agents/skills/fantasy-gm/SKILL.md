---
name: fantasy-gm
description: Operate Assistant GM via its 6 read-only cited MCP tools (runbook, trades, rival, market, odds, player) while honoring config/strategy.json. USE WHEN auditing lineups, evaluating trades, sizing FAAB bids, or scouting rivals. NOT FOR mutating external league rosters.
---

# Fantasy GM Skill

1. Always call deterministic MCP tools (`runbook`, `trades`, `rival`, `market`, `odds`, `player`) before quoting any number.
2. Quote every `[file#path@stamp]` citation returned by the tool verbatim; never invent or interpolate stats.
3. Respect `config/strategy.json` (protected core players, protected draft picks, horizon posture, and `acceptanceDisplayCap` — display `85%+` when raw acceptance probability exceeds 85%).
4. Never claim to execute roster moves, bids, or trade sends — this engine is strictly read-only.
