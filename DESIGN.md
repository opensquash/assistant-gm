# Design System — Assistant GM (`agm`)

Assistant GM follows the **SQUASH** high-contrast dark theme across the Playbook web UI (`src/web/tokens.css.ts`) and Chrome MV3 Side Panel (`extension/sidepanel/sidepanel.css`).

## Color Tokens

| Role | Token (`src/web`) | Token (`extension`) | Hex |
|---|---|---|---|
| Background (Isolation Void) | `--fe-bg` | `--bg` | `#0F0F0F` |
| Primary Surface | `--fe-surface` | `--surf` | `#1A1A1A` |
| Elevated Surface | `--fe-surface-2` | `--surf2` | `#222222` |
| Hairline Border | `--fe-border` | `--bd` | `#2A2A2A` |
| Primary Foreground | `--fe-fg` | `--fg` | `#F2F4F5` |
| Muted Foreground | `--fe-muted` | `--muted` | `#9AA0A6` |
| Anchor Accent (Lime-Gold) | `--fe-accent` | `--acc` | `#D4FA00` |
| Accent Ink (on `#D4FA00`) | `--fe-accent-ink` | `--ink` | `#0F0F0F` |
| Warning / Questionable | `--fe-warn` | `--warn` | `#F59E0B` |
| Danger / Out / P0 | `--fe-danger` | `--bad` | `#F87171` |
| Success / Optimal / Buy | `--fe-ok` | `--ok` | `#4ADE80` |
| Citation / Info | `--fe-info` | — | `#60A5FA` |

Extension action badge background (`extension/service-worker.js`) also uses `#D4FA00`.

## Typography
- **UI Chrome:** `'Segoe UI', system-ui, -apple-system, Roboto, sans-serif` (`--fe-font`)
- **Code, Citations & Monospace Agent Feed:** `'Hack Nerd Font Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (`--fe-mono`)

## UI & Accessibility Rules
1. Keep all color hex values centralized in `:root` (no ad-hoc inline hex colors).
2. Maintain WCAG contrast by pairing `#D4FA00` fills exclusively with `#0F0F0F` ink.
3. Render all dynamic tool/LLM text strictly with `document.createElement` + `textContent` (zero `innerHTML`, zero inline `on*` event handlers).
4. Support keyboard focus rings (`:focus-visible`), `closedby="any"` modals/drawers, and IME-safe Enter handling (`!e.isComposing`).
