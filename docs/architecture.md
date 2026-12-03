# Assistant GM Architecture

## 1. Design Philosophy: Deterministic Math vs. Agent Reasoning

Most AI fantasy tools feed raw web text or uncalibrated tables straight into an LLM and let the model invent projections, probabilities, and FAAB bids. Assistant GM splits responsibilities strictly across two planes:

1. **Deterministic Computation Plane (`src/math/`, `src/providers/`, `src/mcp/`):**
   - Ingests public league data (`bun run sync`) or synthetic fixtures (`bun run demo`).
   - Runs seeded Monte Carlo simulations (`src/math/sim.ts`) with Common Random Numbers (`mulberry32`), mean-preserving Log-Normal marginals, and a 4-factor within-game copula (`game`, `teamPass`, `teamRush`, `own`).
   - Sizes FAAB bids via discrete first-price sealed-bid auction surplus maximization (`optimizeFaabBid`) respecting rival remaining budgets and human round-number focal points.
   - Writes an immutable, timestamped `data/snapshot.json` where every metric includes a `[file#path@stamp]` citation.
2. **Presentation & Agentic Plane (`src/serve.ts`, `src/web/`, `extension/`, `scripts/mcp-stdio.ts`):**
   - Serves `/playbook` (assistant-forward web command center) and `POST /engine/mcp` (6 read-only JSON-RPC 2.0 tools: `runbook`, `trades`, `rival`, `market`, `odds`, `player`).
   - Never makes server-side LLM calls. Instead, the browser Hybrid Agent or any MCP host (Antigravity, Claude Code, Cursor) calls the 6 read-only tools and quotes citations verbatim.

## 2. Four-Factor Latent Copula & Marginals

Independent truncated-Gaussian simulations (`max(0, N(mu, sd))`) suffer two measurable flaws:
- Clamping negative draws at `0` systematically inflates simulated means above projections.
- Independent draws ignore within-game stacking (`QB-WR`, `QB-TE`) and cross-lineup hedge/block covariance (`-2 Cov(S_A, S_B)`).

`src/math/sim.ts` generates latent Gaussian scores per player via:

```
Z_i = a_i * G_game + b_i * P_team + c_i * R_team + d_i * eps_i
```

where `a_i^2 + b_i^2 + c_i^2 + d_i^2 = 1` and `Corr(P_team, R_team) = -0.15`, then transforms each player's `Z_i` through an exact mean-preserving Log-Normal marginal (`sampleLogNormal`).

## 3. First-Price Sealed-Bid FAAB Shading

Rather than flat heuristics or naive OLS, `optimizeFaabBid` solves:

```
b* = argmax_{b in 0..myBudget} (deltaTitle - lambda * b) * P(win | b)
```

modeling each rival's hurdle participation probability, remaining budget ceiling, Sleeper 24h trending velocity, and discrete focal-point clustering at `$5, $10, $15, $20, $25, $30, $40, $50`.

## 4. Extensibility

- **New League Providers:** Add an adapter under `src/providers/` returning an `EngineSnapshot` (`src/types.ts`).
- **Custom Projection Feeds:** Replace or wrap `baselineProjection()` in `src/providers/sleeper.ts` with nflverse `ff_opportunity`, Vegas implied totals (de-vigged via `devigPower()`), or a walk-forward residual stacker.
