// Assistant GM — MV3 Side Panel Controller
// Auto-discovers configured leagues from /engine/api and detects active Sleeper league ID from tab URL.

const DEFAULT_ENGINE = "http://localhost:31345";
const DEFAULT_LLM = "http://localhost:8080/v1";

const badgeEl = document.getElementById("sp-league-badge");
const leagueSel = document.getElementById("sp-league-select");
const playbookLink = document.getElementById("sp-open-playbook");
const dotEl = document.getElementById("sp-dot");
const statusEl = document.getElementById("sp-status-text");
const runbookEl = document.getElementById("sp-runbook-list");
const tradesEl = document.getElementById("sp-trades-list");
const feedEl = document.getElementById("sp-feed");
const modeSel = document.getElementById("sp-mode");
const modelSel = document.getElementById("sp-model");
const inputEl = document.getElementById("sp-input");
const formEl = document.getElementById("sp-form");
const sendBtn = document.getElementById("sp-send");
const engUrlEl = document.getElementById("sp-engine-url");
const llmUrlEl = document.getElementById("sp-llm-url");
const liveEl = document.getElementById("sp-live");

const state = {
  engineUrl: DEFAULT_ENGINE,
  llmUrl: DEFAULT_LLM,
  league: "all",
  leagues: [],
  tools: [],
  models: [],
  llmOnline: false,
  rpcId: 1,
  busy: false,
};

function announce(msg) {
  if (!liveEl) return;
  liveEl.textContent = "";
  requestAnimationFrame(() => { liveEl.textContent = msg; });
}

function setLeague(lg) {
  state.league = lg || "all";
  badgeEl.textContent = state.league === "all" ? "All" : state.league.toUpperCase();
  if (leagueSel) leagueSel.value = state.league;
}

function selectView(view) {
  document.querySelectorAll("[role='tab']").forEach((t) => {
    const on = t.dataset.view === view;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll("[role='tabpanel']").forEach((p) => {
    p.hidden = p.id !== "v-" + view;
  });
}

async function detectActiveTabLeague() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = tab?.url || "";
    for (const lg of state.leagues) {
      if ((lg.leagueId && url.includes(lg.leagueId)) || url.includes("league=" + lg.key)) {
        setLeague(lg.key);
        return;
      }
    }
  } catch (err) {
    console.error("Tab league detection failed:", err);
  }
}

async function mcpRpc(method, params) {
  const res = await fetch(state.engineUrl.replace(/\/+$/, "") + "/engine/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: state.rpcId++, method, ...(params ? { params } : {}) }),
  });
  if (!res.ok) throw new Error("MCP HTTP " + res.status);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "MCP error");
  return j.result;
}

async function callTool(name, args = {}) {
  const r = await mcpRpc("tools/call", { name, arguments: args });
  return {
    name,
    text: (r.content || []).map((c) => c.text || "").join("\n"),
    data: r.structuredContent ?? null,
  };
}

function makeCard({ cls = "p2", metaLeft, metaRight, title, why, actions = [] }) {
  const el = document.createElement("article");
  el.className = "sp-card " + cls;
  const meta = document.createElement("div");
  meta.className = "sp-meta";
  const ml = document.createElement("span"); ml.textContent = metaLeft;
  const mr = document.createElement("span"); mr.textContent = metaRight;
  meta.append(ml, mr);
  const t = document.createElement("div"); t.className = "sp-title"; t.textContent = title;
  const w = document.createElement("div"); w.className = "sp-why"; w.textContent = why;
  el.append(meta, t, w);
  if (actions.length) {
    const row = document.createElement("div");
    row.className = "sp-actions";
    for (const a of actions) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sp-btn";
      b.textContent = a.label;
      b.addEventListener("click", a.onClick);
      row.append(b);
    }
    el.append(row);
  }
  return el;
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const prev = btn.textContent;
    btn.textContent = "Copied";
    announce("Copied to clipboard");
    setTimeout(() => { btn.textContent = prev; }, 1400);
  } catch (err) {
    console.error("Clipboard copy failed:", err);
  }
}

async function renderRunbookAndTrades() {
  const lgArg = state.league === "all" ? {} : { league: state.league };
  runbookEl.replaceChildren();
  tradesEl.replaceChildren();
  try {
    const rb = await callTool("runbook", lgArg);
    const rows = [...(rb.data?.open || []), ...(rb.data?.later || [])];
    if (!rows.length) {
      runbookEl.append(makeCard({ cls: "p2", metaLeft: "ALL CLEAR", metaRight: "", title: "All lineups optimal", why: "No immediate actions open." }));
    } else {
      for (const r of rows) {
        const actions = [{ label: "Ask Agent", onClick: () => { selectView("agent"); askAgent("Verify & explain: " + r.title); } }];
        if (r.copy) actions.push({ label: "Copy Pitch", onClick: (e) => copyText(r.copy, e.currentTarget) });
        runbookEl.append(makeCard({
          cls: "p" + r.pri,
          metaLeft: "P" + r.pri + " · " + r.league + (r.lock ? " · " + r.lock.display : ""),
          metaRight: r.impact?.display || "",
          title: r.title,
          why: r.why + " " + (r.impact?.cite || ""),
          actions,
        }));
      }
    }
  } catch (err) {
    runbookEl.append(makeCard({ cls: "p0", metaLeft: "ERROR", metaRight: "", title: "Runbook unavailable", why: String(err?.message || err) }));
  }

  try {
    const tr = await callTool("trades", lgArg);
    const pkgs = (tr.data?.leagues || []).flatMap((L) => (L.packages || []).map((p) => ({ ...p, leagueKey: L.league })));
    if (!pkgs.length) {
      tradesEl.append(makeCard({ cls: "p2", metaLeft: "TRADES", metaRight: "", title: "No active trade packages", why: "Deadline passed or no packages clear threshold." }));
    } else {
      for (const p of pkgs) {
        tradesEl.append(makeCard({
          cls: "p2",
          metaLeft: p.leagueKey.toUpperCase() + " #" + p.rank + " · " + p.with + " (" + p.withRecord + ")",
          metaRight: (p.dTitle?.display || "") + " · " + (p.pAccept?.display || "") + " accept",
          title: "Give " + p.give.join(" + ") + " → Get " + p.get.join(" + "),
          why: p.why,
          actions: [
            { label: "Copy Pitch", onClick: (e) => copyText(p.pitch, e.currentTarget) },
            { label: "Scout Rival", onClick: () => { selectView("agent"); askAgent("/rival " + p.with); } },
          ],
        }));
      }
    }
  } catch (err) {
    tradesEl.append(makeCard({ cls: "p0", metaLeft: "ERROR", metaRight: "", title: "Trades unavailable", why: String(err?.message || err) }));
  }
}

async function probeAll() {
  const base = state.engineUrl.replace(/\/+$/, "");
  if (playbookLink) playbookLink.href = base + "/playbook";
  try {
    const apiRes = await fetch(base + "/engine/api");
    if (apiRes.ok) {
      const api = await apiRes.json();
      state.leagues = api.leagues || [];
      leagueSel.replaceChildren();
      const allOpt = document.createElement("option");
      allOpt.value = "all"; allOpt.textContent = "All Leagues";
      leagueSel.append(allOpt);
      for (const lg of state.leagues) {
        const opt = document.createElement("option");
        opt.value = lg.key; opt.textContent = lg.name;
        leagueSel.append(opt);
      }
      leagueSel.value = state.league;
    }
  } catch {}

  try {
    const list = await mcpRpc("tools/list");
    state.tools = list.tools || [];
  } catch {
    state.tools = [];
  }

  try {
    const mr = await fetch(state.llmUrl.replace(/\/+$/, "") + "/models");
    if (!mr.ok) throw new Error("HTTP " + mr.status);
    const mj = await mr.json();
    state.models = (mj.data || []).map((m) => m.id).filter(Boolean);
    state.llmOnline = state.models.length > 0;
  } catch {
    state.models = [];
    state.llmOnline = false;
  }

  modelSel.replaceChildren();
  if (state.models.length) {
    for (const id of state.models) {
      const o = document.createElement("option"); o.value = id; o.textContent = id;
      modelSel.append(o);
    }
    modelSel.disabled = false;
  } else {
    const o = document.createElement("option"); o.value = ""; o.textContent = "offline";
    modelSel.append(o); modelSel.disabled = true;
  }

  dotEl.className = "sp-dot " + (state.tools.length && state.llmOnline ? "ok" : state.tools.length ? "" : "bad");
  statusEl.textContent = !state.tools.length
    ? "Engine unreachable (" + base + ")"
    : state.llmOnline
      ? "MCP " + state.tools.length + " tools · LLM live"
      : "MCP " + state.tools.length + " tools · Deterministic";
}

function addMsg(cls, text) {
  const el = document.createElement("div");
  el.className = "sp-msg " + cls;
  el.textContent = text;
  feedEl.append(el);
  feedEl.scrollTop = feedEl.scrollHeight;
}

async function runDeterministic(raw) {
  const t = raw.trim();
  const lg = state.league === "all" ? undefined : state.league;
  if (t.startsWith("/player ")) return (await callTool("player", { query: t.slice(8).trim(), ...(lg ? { league: lg } : {}) })).text;
  if (t.startsWith("/rival ")) return (await callTool("rival", { manager: t.slice(7).trim(), ...(lg ? { league: lg } : {}) })).text;
  if (t.startsWith("/trades")) return (await callTool("trades", lg ? { league: lg } : {})).text;
  if (t.startsWith("/odds")) return (await callTool("odds", lg ? { league: lg } : {})).text;
  if (t.startsWith("/market")) return (await callTool("market", lg ? { league: lg } : {})).text;
  return (await callTool("runbook", lg ? { league: lg } : {})).text;
}

async function askAgent(raw) {
  const q = raw.trim();
  if (!q || state.busy) return;
  state.busy = true;
  sendBtn.disabled = true;
  addMsg("user", q);
  try {
    if (q.startsWith("/") || modeSel.value === "mcp" || !state.llmOnline) {
      addMsg("assistant", await runDeterministic(q));
    } else {
      const oaiTools = state.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
      const msgs = [
        { role: "system", content: "Deterministic Fantasy GM Agent. Call MCP tools and quote [file#path@stamp]. Active league: " + state.league },
        { role: "user", content: q },
      ];
      let answer = "";
      for (let i = 0; i < 4; i++) {
        const res = await fetch(state.llmUrl.replace(/\/+$/, "") + "/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: modelSel.value, messages: msgs, tools: oaiTools, tool_choice: "auto", temperature: 0.2 }),
        });
        if (!res.ok) throw new Error("LLM HTTP " + res.status);
        const j = await res.json();
        const msg = j.choices?.[0]?.message;
        msgs.push(msg);
        if (!msg?.tool_calls?.length) { answer = (msg?.content || "").trim(); break; }
        for (const c of msg.tool_calls) {
          let args = {}; try { args = JSON.parse(c.function?.arguments || "{}"); } catch {}
          const out = await callTool(c.function?.name, args);
          msgs.push({ role: "tool", tool_call_id: c.id, name: out.name, content: out.text.slice(0, 5000) });
        }
      }
      addMsg("assistant", answer || (await runDeterministic(q)));
    }
  } catch (err) {
    let fb = "";
    try { fb = await runDeterministic(q); } catch (e) { fb = String(e?.message || e); }
    addMsg("err", "Fallback (" + String(err?.message || err) + "):\n" + fb);
  } finally {
    state.busy = false;
    sendBtn.disabled = false;
  }
}

leagueSel?.addEventListener("change", async () => {
  setLeague(leagueSel.value);
  await renderRunbookAndTrades();
});
document.getElementById("sp-refresh")?.addEventListener("click", async () => {
  await probeAll();
  await detectActiveTabLeague();
  await renderRunbookAndTrades();
});
const tabButtons = Array.from(document.querySelectorAll("[role='tab']"));
tabButtons.forEach((t, idx) => {
  t.addEventListener("click", () => selectView(t.dataset.view));
  t.addEventListener("keydown", (e) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabButtons.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabButtons.length - 1;
    if (next >= 0) { e.preventDefault(); selectView(tabButtons[next].dataset.view); tabButtons[next].focus(); }
  });
});
document.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", () => askAgent(b.dataset.ask)));
inputEl?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (e.isComposing || e.keyCode === 229) return;
    formEl.requestSubmit();
  }
});
formEl?.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = inputEl.value; inputEl.value = "";
  askAgent(v);
});
document.getElementById("sp-save-eps")?.addEventListener("click", async () => {
  state.engineUrl = engUrlEl.value.trim() || DEFAULT_ENGINE;
  state.llmUrl = llmUrlEl.value.trim() || DEFAULT_LLM;
  await chrome.storage.local.set({ engineUrl: state.engineUrl, llmUrl: state.llmUrl });
  await probeAll();
  await detectActiveTabLeague();
  await renderRunbookAndTrades();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "FE_SCOUT_PLAYER" && msg.query) {
    selectView("agent");
    askAgent("/player " + msg.query);
  }
});
chrome.tabs.onActivated.addListener(async () => { await detectActiveTabLeague(); await renderRunbookAndTrades(); });
chrome.tabs.onUpdated.addListener(async (_id, info) => { if (info.status === "complete") { await detectActiveTabLeague(); await renderRunbookAndTrades(); } });

async function boot() {
  const saved = await chrome.storage.local.get(["engineUrl", "llmUrl"]);
  if (saved.engineUrl) { state.engineUrl = saved.engineUrl; engUrlEl.value = saved.engineUrl; }
  if (saved.llmUrl) { state.llmUrl = saved.llmUrl; llmUrlEl.value = saved.llmUrl; }
  await probeAll();
  await detectActiveTabLeague();
  await renderRunbookAndTrades();
  const { pendingScout } = await chrome.storage.session.get("pendingScout");
  if (pendingScout?.query && Date.now() - pendingScout.at < 30000) {
    await chrome.storage.session.remove("pendingScout");
    selectView("agent");
    await askAgent("/player " + pendingScout.query);
  }
}
boot();
