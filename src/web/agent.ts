import { DEFAULT_LLM_BASE_URL } from "../config.ts";

export function esc(s: unknown): string {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function agentPanelHtml(prefix: string, leagueKey: string): string {
  return `<div class="agent-box" data-agent-root="${esc(prefix)}" data-league="${esc(leagueKey)}">
  <div class="agent-head">
    <div class="agent-row">
      <strong>Assistant GM</strong>
      <span class="meta" data-agent-status>Connecting to /engine/mcp…</span>
    </div>
    <div class="agent-row">
      <select class="pill-btn" data-agent-mode aria-label="Inference mode">
        <option value="hybrid">Hybrid (LLM + MCP)</option>
        <option value="mcp">Deterministic MCP</option>
      </select>
      <select class="pill-btn" data-agent-model aria-label="LLM model" disabled>
        <option value="">offline</option>
      </select>
      <button type="button" class="pill-btn" data-copy-brief>Copy Brief</button>
    </div>
    <details class="why">
      <summary>LLM Endpoint</summary>
      <label class="meta" style="display:block;margin-top:6px">OpenAI-compatible /v1 URL
        <input type="url" data-llm-url value="${esc(DEFAULT_LLM_BASE_URL)}" style="width:100%;margin-top:4px;padding:6px;border-radius:6px;border:1px solid var(--fe-border);background:var(--fe-bg)">
      </label>
      <button type="button" class="pill-btn" data-probe-llm style="margin-top:6px">Reconnect LLM</button>
    </details>
  </div>
  <div class="agent-feed" role="log" aria-label="GM Agent conversation" data-agent-feed></div>
  <div class="chips">
    <button type="button" class="chip" data-ask="/runbook">Runbook</button>
    <button type="button" class="chip" data-ask="/trades">Trades</button>
    <button type="button" class="chip" data-ask="/odds">Odds</button>
    <button type="button" class="chip" data-ask="/market">Market</button>
    <button type="button" class="chip" data-ask="/player Allen">Scout Allen</button>
  </div>
  <form class="agent-form" data-agent-form>
    <label for="${esc(prefix)}-input" class="visually-hidden">Ask GM Agent or enter a slash command</label>
    <textarea id="${esc(prefix)}-input" class="agent-input" data-agent-input placeholder="/runbook, /trades, /player <name>, /rival <mgr>, or ask…"></textarea>
    <button type="submit" class="pill-btn primary" data-agent-send>Send</button>
  </form>
</div>`;
}

export function agentClientJs(): string {
  return `// Assistant GM Browser Hybrid Agent
// Zero untrusted HTML insertion; pure text-node DOM formatting + IME-safe Enter submit.
(function () {
  let rpcId = 1;
  let tools = [];
  let strategy = null;
  const DEFAULT_LLM = ${JSON.stringify(DEFAULT_LLM_BASE_URL)};

  async function mcpRpc(method, params) {
    const res = await fetch("/engine/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, ...(params ? { params } : {}) }),
    });
    if (!res.ok) throw new Error("MCP HTTP " + res.status);
    const j = await res.json();
    if (j.error) throw new Error(j.error.message || "MCP error");
    return j.result;
  }

  async function callTool(name, args) {
    const r = await mcpRpc("tools/call", { name, arguments: args || {} });
    return {
      name,
      text: (r.content || []).map((c) => c.text || "").join("\\n"),
      data: r.structuredContent ?? null,
    };
  }

  async function runDeterministic(raw, league) {
    const t = raw.trim();
    const lg = league && league !== "all" ? league : undefined;
    if (t.startsWith("/player ")) return (await callTool("player", { query: t.slice(8).trim(), ...(lg ? { league: lg } : {}) })).text;
    if (t.startsWith("/rival ")) return (await callTool("rival", { manager: t.slice(7).trim(), ...(lg ? { league: lg } : {}) })).text;
    if (t.startsWith("/trades")) return (await callTool("trades", lg ? { league: lg } : {})).text;
    if (t.startsWith("/odds")) return (await callTool("odds", lg ? { league: lg } : {})).text;
    if (t.startsWith("/market")) return (await callTool("market", lg ? { league: lg } : {})).text;
    return (await callTool("runbook", lg ? { league: lg } : {})).text;
  }

  function appendMsg(feed, cls, text) {
    const el = document.createElement("div");
    el.className = "msg " + cls;
    el.textContent = text;
    feed.append(el);
    feed.scrollTop = feed.scrollHeight;
  }

  async function wireRoot(root) {
    const league = root.dataset.league || "all";
    const statusEl = root.querySelector("[data-agent-status]");
    const modeSel = root.querySelector("[data-agent-mode]");
    const modelSel = root.querySelector("[data-agent-model]");
    const llmInput = root.querySelector("[data-llm-url]");
    const feed = root.querySelector("[data-agent-feed]");
    const form = root.querySelector("[data-agent-form]");
    const input = root.querySelector("[data-agent-input]");
    const sendBtn = root.querySelector("[data-agent-send]");
    let models = [];
    let busy = false;

    const savedLlm = localStorage.getItem("fe.llmUrl");
    if (savedLlm && llmInput) llmInput.value = savedLlm;

    async function probe() {
      const llmBase = (llmInput?.value || DEFAULT_LLM).replace(/\\/+$/, "");
      try {
        const list = await mcpRpc("tools/list");
        tools = list.tools || [];
      } catch {
        tools = [];
      }
      try {
        const sr = await fetch("/engine/strategy.json");
        if (sr.ok) strategy = await sr.json();
      } catch {}
      try {
        const mr = await fetch(llmBase + "/models");
        if (!mr.ok) throw new Error("HTTP " + mr.status);
        const mj = await mr.json();
        models = (mj.data || []).map((m) => m.id).filter(Boolean);
      } catch {
        models = [];
      }
      modelSel.replaceChildren();
      if (models.length) {
        for (const id of models) {
          const o = document.createElement("option");
          o.value = id;
          o.textContent = id;
          modelSel.append(o);
        }
        modelSel.disabled = false;
      } else {
        const o = document.createElement("option");
        o.value = "";
        o.textContent = "deterministic";
        modelSel.append(o);
        modelSel.disabled = true;
      }
      statusEl.textContent = tools.length
        ? (models.length ? "MCP " + tools.length + " tools · LLM live" : "MCP " + tools.length + " tools · Deterministic")
        : "MCP offline";
    }

    async function ask(raw) {
      const q = raw.trim();
      if (!q || busy) return;
      busy = true;
      sendBtn.disabled = true;
      appendMsg(feed, "user", q);
      try {
        if (q.startsWith("/") || modeSel.value === "mcp" || !models.length) {
          appendMsg(feed, "assistant", await runDeterministic(q, league));
        } else {
          const llmBase = (llmInput?.value || DEFAULT_LLM).replace(/\\/+$/, "");
          const oaiTools = tools.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.inputSchema },
          }));
          const sys = "Deterministic Fantasy GM Agent. Call MCP tools for every stat, quote [file#path@stamp] citations verbatim, and honor strategy.json: " + JSON.stringify(strategy?.gmStyle || {});
          const msgs = [{ role: "system", content: sys }, { role: "user", content: q }];
          let answer = "";
          for (let i = 0; i < 4; i++) {
            const r = await fetch(llmBase + "/chat/completions", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ model: modelSel.value, messages: msgs, tools: oaiTools, tool_choice: "auto", temperature: 0.2 }),
            });
            if (!r.ok) throw new Error("LLM HTTP " + r.status);
            const j = await r.json();
            const msg = j.choices?.[0]?.message;
            msgs.push(msg);
            if (!msg?.tool_calls?.length) { answer = (msg?.content || "").trim(); break; }
            for (const c of msg.tool_calls) {
              let a = {};
              try { a = JSON.parse(c.function?.arguments || "{}"); } catch {}
              const out = await callTool(c.function?.name, a);
              msgs.push({ role: "tool", tool_call_id: c.id, name: out.name, content: out.text.slice(0, 5000) });
            }
          }
          appendMsg(feed, "assistant", answer || (await runDeterministic(q, league)));
        }
      } catch (err) {
        let fb = "";
        try { fb = await runDeterministic(q, league); } catch (e) { fb = String(e); }
        appendMsg(feed, "err", "Fallback (" + String(err?.message || err) + "):\\n" + fb);
      } finally {
        busy = false;
        sendBtn.disabled = false;
      }
    }

    root.querySelector("[data-probe-llm]")?.addEventListener("click", () => {
      if (llmInput?.value) localStorage.setItem("fe.llmUrl", llmInput.value.trim());
      probe();
    });
    root.querySelector("[data-copy-brief]")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const [rb, od] = await Promise.all([
        callTool("runbook", league !== "all" ? { league } : {}),
        callTool("odds", league !== "all" ? { league } : {}),
      ]);
      await navigator.clipboard.writeText(rb.text + "\\n\\n" + od.text);
      const prev = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = prev; }, 1400);
    });
    root.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.ask)));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (e.isComposing || e.keyCode === 229) return;
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value;
      input.value = "";
      ask(v);
    });

    await probe();
    appendMsg(feed, "assistant", "Ready. Try /runbook, /trades, /player Allen, or connect any OpenAI-compatible local LLM.");
  }

  // Tabs (ARIA arrow navigation)
  const tabs = Array.from(document.querySelectorAll("[role='tab']"));
  function showTab(id) {
    tabs.forEach((t) => {
      const on = t.id === id;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute("aria-controls") || "");
      if (panel) panel.hidden = !on;
    });
  }
  tabs.forEach((t, idx) => {
    t.addEventListener("click", () => showTab(t.id));
    t.addEventListener("keydown", (e) => {
      let next = -1;
      if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
      else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabs.length - 1;
      if (next >= 0) { e.preventDefault(); showTab(tabs[next].id); tabs[next].focus(); }
    });
  });

  // Set vs Optimal lineup toggle
  document.querySelectorAll("[data-lineup-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.lineupMode;
      document.querySelectorAll("[data-lineup-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      document.querySelectorAll("[data-lineup-view]").forEach((el) => { el.hidden = el.dataset.lineupView !== mode; });
    });
  });

  // Copy pitch buttons
  document.querySelectorAll("[data-copy-text]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(btn.dataset.copyText || "");
      const prev = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = prev; }, 1400);
    });
  });

  // Ctrl+K / Cmd+K Quick Player Modal
  const searchDialog = document.getElementById("fe-search-dialog");
  const searchInput = document.getElementById("fe-search-input");
  const searchOut = document.getElementById("fe-search-out");
  function openSearch() {
    if (!searchDialog) return;
    if (!searchDialog.open) searchDialog.showModal();
    searchInput?.focus();
  }
  document.getElementById("fe-open-search")?.addEventListener("click", openSearch);
  document.getElementById("fe-close-search")?.addEventListener("click", () => {
    if (searchDialog?.open) searchDialog.close();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    }
  });
  searchDialog?.addEventListener("click", (e) => {
    if (e.target === searchDialog) searchDialog.close();
  });
  document.getElementById("fe-search-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = (searchInput?.value || "").trim();
    if (!q || !searchOut) return;
    const out = await callTool("player", { query: q });
    searchOut.textContent = out.text;
  });

  document.querySelectorAll("[data-agent-root]").forEach((r) => wireRoot(r));
})();
`;
}
