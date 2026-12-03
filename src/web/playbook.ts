import { loadStrategy } from "../config.ts";
import type { EngineSnapshot, LineupSlot } from "../types.ts";
import { agentPanelHtml, esc } from "./agent.ts";
import { baseCss } from "./tokens.css.ts";

function renderSlotsTable(rows: LineupSlot[], caption: string): string {
  return `<div class="table-wrapper"><table>
    <caption class="visually-hidden">${esc(caption)}</caption>
    <thead><tr>
      <th scope="col">Slot</th><th scope="col">Player</th><th scope="col">Matchup</th>
      <th scope="col" class="num">Proj</th><th scope="col" class="num">Floor–Ceil</th>
      <th scope="col" class="num">O/U</th><th scope="col" class="num">WOPR</th><th scope="col">Status</th>
    </tr></thead>
    <tbody>${rows
      .map(
        (r) => `<tr>
      <td><span class="tag">${esc(r.slot)}</span></td>
      <td><strong>${esc(r.player)}</strong> <span class="meta">${esc(r.pos)} · ${esc(r.team)}</span></td>
      <td>${esc(r.opp)} <span class="meta">${esc(r.kickoff)}</span></td>
      <td class="num"><strong>${r.proj.toFixed(1)}</strong></td>
      <td class="num">${r.floor.toFixed(1)}–${r.ceil.toFixed(1)}</td>
      <td class="num">${r.vegasTotal.toFixed(1)} (${r.spread > 0 ? "+" : ""}${r.spread})</td>
      <td class="num">${r.wopr !== undefined ? r.wopr.toFixed(2) : "—"}</td>
      <td><span class="tag ${esc(r.status)}">${esc(r.status)}</span></td>
    </tr>`,
      )
      .join("")}</tbody>
  </table></div>`;
}

export function renderPlaybookHtml(snap: EngineSnapshot, leagueKey?: string): string {
  const strat = loadStrategy();
  const active =
    snap.leagues.find((l) => l.league === leagueKey) || snap.leagues[0];
  const lg = active.league;
  const lgStrat = strat.leagues[lg];
  const openActs = snap.runbook.open.filter((a) => a.league === lg);
  const laterActs = snap.runbook.later.filter((a) => a.league === lg);
  const tradeInfo = snap.trades[lg];
  const waivers = snap.waivers[lg] || [];
  const market = snap.market[lg] || [];
  const rivals = snap.rivals.filter((r) => r.league === lg);

  const m = active.matchup;
  const setPct = Math.round(m.setWinProb * 100);
  const optPct = Math.round(m.optWinProb * 100);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>Assistant GM · ${esc(active.name)}</title>
  <style>${baseCss()}</style>
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to main content</a>
  <header class="topbar">
    <div class="brand">
      <span class="brand-dot" aria-hidden="true"></span>
      <span>Assistant GM</span>
      <span class="meta">Season ${snap.season} · Week ${snap.week}</span>
    </div>
    <nav class="nav-row" aria-label="League selector and tools">
      ${snap.leagues
        .map(
          (l) =>
            `<a class="pill-btn" href="/playbook?league=${esc(l.league)}" aria-pressed="${l.league === lg}">${esc(l.name)}</a>`,
        )
        .join("")}
      <button type="button" id="fe-open-search" class="pill-btn">Search (Ctrl+K)</button>
      <button type="button" class="pill-btn primary drawer-btn" popovertarget="fe-agent-drawer">GM Agent</button>
    </nav>
  </header>

  <div class="shell">
    <main id="main-content">
      <section class="card hero" aria-label="Matchup hero">
        <div>
          <h1>${esc(active.name)} · Wk ${snap.week} vs ${esc(m.opponent)} (${esc(m.oppRecord)})</h1>
          <div class="meta">Record ${esc(active.record)} (#${active.rank}/${active.teams}) · Posture: ${esc(lgStrat?.horizon || strat.gmStyle.defaultPosture)} · Next lock: ${esc(snap.runbook.nextLock.display)}</div>
          <div data-lineup-view="opt">
            <div class="prob-bar" role="img" aria-label="Optimal win probability ${optPct}%"><div class="prob-fill" style="width:${optPct}%"></div></div>
            <div class="meta">Optimal Lineup: <strong>${m.optPts.toFixed(1)}</strong> vs ${m.oppPts.toFixed(1)} · Win Prob <strong>${optPct}%</strong></div>
          </div>
          <div data-lineup-view="set" hidden>
            <div class="prob-bar" role="img" aria-label="Current set win probability ${setPct}%"><div class="prob-fill" style="width:${setPct}%"></div></div>
            <div class="meta">Current Set: <strong>${m.setPts.toFixed(1)}</strong> vs ${m.oppPts.toFixed(1)} · Win Prob <strong>${setPct}%</strong></div>
          </div>
          <div class="kpi-row">
            <div class="kpi"><div class="lbl">Playoffs</div><div class="val">${esc(active.playoffProb.display)}</div></div>
            <div class="kpi"><div class="lbl">1st-Rd Bye</div><div class="val">${esc(active.byeProb.display)}</div></div>
            <div class="kpi"><div class="lbl">Title Odds</div><div class="val">${esc(active.titleProb.display)}</div></div>
          </div>
        </div>
        <div class="nav-row" role="group" aria-label="Lineup mode">
          <button type="button" class="pill-btn" data-lineup-mode="opt" aria-pressed="true">Optimal</button>
          <button type="button" class="pill-btn" data-lineup-mode="set" aria-pressed="false">Current Set</button>
        </div>
      </section>

      <section class="card" aria-label="Do now prioritized actions">
        <h2 style="margin:0 0 10px;font-size:16px">Do Now · Runbook Gate</h2>
        ${
          openActs.length
            ? openActs
                .map(
                  (a) => `<article class="action-item p${a.pri}">
            <div class="action-head">
              <span class="tag p${a.pri}">P${a.pri} · ${esc(a.kind.toUpperCase())}</span>
              <span class="meta">${esc(a.lock.display)} · <strong>${esc(a.impact.display)}</strong></span>
            </div>
            <div class="action-title">${esc(a.title)}</div>
            <details class="why"><summary>Why &amp; citation</summary><p>${esc(a.why)} <span class="cite">${esc(a.impact.cite)}</span></p></details>
          </article>`,
                )
                .join("")
            : `<p class="meta">All clear — no P0/P1 lineup actions open.</p>`
        }
      </section>

      <section class="card" aria-label="Playbook workspaces">
        <div class="tabs" role="tablist" aria-label="Playbook views">
          <button type="button" role="tab" id="tab-lineup" aria-selected="true" aria-controls="panel-lineup">Matchup &amp; Lineup</button>
          <button type="button" role="tab" id="tab-trades" aria-selected="false" aria-controls="panel-trades" tabindex="-1">Trade Desk</button>
          <button type="button" role="tab" id="tab-waivers" aria-selected="false" aria-controls="panel-waivers" tabindex="-1">Waivers &amp; FAAB</button>
          <button type="button" role="tab" id="tab-market" aria-selected="false" aria-controls="panel-market" tabindex="-1">Market &amp; Usage</button>
          <button type="button" role="tab" id="tab-rivals" aria-selected="false" aria-controls="panel-rivals" tabindex="-1">Odds &amp; Rivals</button>
        </div>

        <div id="panel-lineup" role="tabpanel" aria-labelledby="tab-lineup">
          <div data-lineup-view="opt">
            <h3 style="margin:0 0 8px;font-size:14px">Optimal Starters</h3>
            ${renderSlotsTable(active.startersOpt, "Optimal starting lineup")}
          </div>
          <div data-lineup-view="set" hidden>
            <h3 style="margin:0 0 8px;font-size:14px">Current Set Starters</h3>
            ${renderSlotsTable(active.startersSet, "Current set starting lineup")}
          </div>
          <h3 style="margin:14px 0 8px;font-size:14px">Bench</h3>
          ${renderSlotsTable(active.bench, "Bench players")}
        </div>

        <div id="panel-trades" role="tabpanel" aria-labelledby="tab-trades" hidden>
          ${
            tradeInfo?.deadlinePassed
              ? `<p class="meta">Trade deadline has passed for ${esc(active.name)}.</p>`
              : tradeInfo?.packages.length
                ? tradeInfo.packages
                    .map(
                      (p) => `<article class="action-item">
                  <div class="action-head">
                    <strong>#${p.rank} · ${esc(p.with)} (${esc(p.withRecord)})</strong>
                    <span class="meta">${esc(p.dTitle.display)} · ${esc(p.pAccept.display)} accept</span>
                  </div>
                  <div class="action-title">Give ${esc(p.give.join(" + "))} → Get ${esc(p.get.join(" + "))}</div>
                  <details class="why"><summary>Rationale &amp; pitch</summary>
                    <p>${esc(p.why)} <span class="cite">${esc(p.dTitle.cite)}</span></p>
                    <p>${esc(p.pitch)}</p>
                  </details>
                  <button type="button" class="pill-btn" style="margin-top:8px" data-copy-text="${esc(p.pitch)}">Copy Trade Pitch</button>
                </article>`,
                    )
                    .join("")
                : `<p class="meta">No fair trade packages clear the title-odds threshold.</p>`
          }
          ${laterActs
            .map(
              (a) => `<p class="meta">Queued: ${esc(a.title)} (${esc(a.impact.display)})</p>`,
            )
            .join("")}
        </div>

        <div id="panel-waivers" role="tabpanel" aria-labelledby="tab-waivers" hidden>
          <div class="table-wrapper"><table>
            <caption class="visually-hidden">Waiver and FAAB recommendations</caption>
            <thead><tr><th scope="col">#</th><th scope="col">Add</th><th scope="col">Drop</th><th scope="col" class="num">Proj</th><th scope="col" class="num">Bid</th><th scope="col" class="num">Win%</th><th scope="col">Impact</th></tr></thead>
            <tbody>${waivers
              .map(
                (w) => `<tr>
              <td>${w.rank}</td>
              <td><strong>${esc(w.player)}</strong> <span class="meta">${esc(w.pos)} · ${esc(w.team)}</span></td>
              <td>${esc(w.drop)}</td>
              <td class="num">${w.proj.toFixed(1)}</td>
              <td class="num"><strong>$${w.bid}</strong></td>
              <td class="num">${Math.round(w.winBidProb * 100)}%</td>
              <td>${esc(w.dTitle.display)} <details class="why"><summary>Why</summary>${esc(w.why)} <span class="cite">${esc(w.dTitle.cite)}</span></details></td>
            </tr>`,
              )
              .join("")}</tbody>
          </table></div>
        </div>

        <div id="panel-market" role="tabpanel" aria-labelledby="tab-market" hidden>
          <div class="table-wrapper"><table>
            <caption class="visually-hidden">Market inefficiencies</caption>
            <thead><tr><th scope="col">Signal</th><th scope="col">Player</th><th scope="col" class="num">Engine</th><th scope="col" class="num">Market</th><th scope="col" class="num">Edge</th><th scope="col">Cite</th></tr></thead>
            <tbody>${market
              .map(
                (r) => `<tr>
              <td><span class="tag ${esc(r.tag)}">${esc(r.tag)}</span></td>
              <td><strong>${esc(r.player)}</strong> <span class="meta">${esc(r.pos)} · ${esc(r.team)}</span></td>
              <td class="num">${r.engineValue}</td>
              <td class="num">${r.marketValue}</td>
              <td class="num">${r.edge > 0 ? "+" : ""}${r.edge}</td>
              <td><span class="cite">${esc(r.cite)}</span></td>
            </tr>`,
              )
              .join("")}</tbody>
          </table></div>
        </div>

        <div id="panel-rivals" role="tabpanel" aria-labelledby="tab-rivals" hidden>
          <p class="meta">Protected core: ${esc((lgStrat?.protectCore || []).join(", ") || "None")} · Protected picks: ${esc((lgStrat?.protectPicks || []).join(", ") || "None")}</p>
          ${rivals
            .map(
              (r) => `<article class="action-item">
            <div class="action-head"><strong>${esc(r.manager)} (${esc(r.record)})</strong><span class="meta">FAAB $${r.faabLeft} · ${r.tradeCount} trades</span></div>
            <div class="meta">Needs: ${esc(r.needs.join(", "))} · Surplus: ${esc(r.surplus.join(", "))}</div>
            <p style="margin:6px 0 0;font-size:13px">${esc(r.tendency)} <span class="cite">${esc(r.cite)}</span></p>
          </article>`,
            )
            .join("")}
        </div>
      </section>
    </main>

    <aside class="agent-rail" aria-label="GM Agent sidebar">
      ${agentPanelHtml("rail", lg)}
    </aside>
  </div>

  <dialog id="fe-search-dialog" class="fe-modal" closedby="any" aria-label="Quick player lookup">
    <form id="fe-search-form" style="display:flex;gap:8px;margin-bottom:10px">
      <label for="fe-search-input" class="visually-hidden">Player name or team</label>
      <input id="fe-search-input" type="search" placeholder="Search player (e.g. Allen, McConkey, Smith)…" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid var(--fe-border);background:var(--fe-bg)">
      <button type="submit" class="pill-btn primary">Lookup</button>
      <button type="button" id="fe-close-search" class="pill-btn" command="close" commandfor="fe-search-dialog">Close</button>
    </form>
    <pre id="fe-search-out" class="msg assistant" style="margin:0;min-height:80px">Type a player name and press Enter to query deterministic /engine/mcp.</pre>
  </dialog>

  <dialog id="fe-agent-drawer" class="fe-drawer" popover="manual" aria-label="GM Agent drawer">
    <div style="display:flex;justify-content:flex-end;padding:8px 12px;border-bottom:1px solid var(--fe-border)">
      <button type="button" class="pill-btn" popovertarget="fe-agent-drawer" popovertargetaction="hide">Close</button>
    </div>
    ${agentPanelHtml("drawer", lg)}
  </dialog>

  <script src="/engine/agent.js"></script>
</body>
</html>`;
}
