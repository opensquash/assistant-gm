// Design tokens and base accessible CSS for Assistant GM.
// Uses SQUASH dark lime-gold palette (--fe-*) with zero raw hex values outside :root.

export function baseCss(): string {
  return `:root{
  --fe-bg:#0F0F0F;--fe-surface:#1A1A1A;--fe-surface-2:#222222;--fe-border:#2A2A2A;
  --fe-fg:#F2F4F5;--fe-muted:#9AA0A6;--fe-accent:#D4FA00;--fe-accent-ink:#0F0F0F;
  --fe-warn:#F59E0B;--fe-danger:#F87171;--fe-ok:#4ADE80;--fe-info:#60A5FA;
  --fe-radius:10px;--fe-font:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;
  --fe-mono:'Hack Nerd Font Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
*{box-sizing:border-box}
html{color-scheme:dark;background:var(--fe-bg);color:var(--fe-fg);font-family:var(--fe-font);line-height:1.45}
body{margin:0;min-height:100dvh}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.skip-link{position:absolute;left:-9999px;top:0;background:var(--fe-accent);color:var(--fe-accent-ink);padding:8px 14px;font-weight:700;border-radius:6px;z-index:200}
.skip-link:focus{left:12px;top:12px}
a{color:var(--fe-accent)}
:focus-visible{outline:2px solid var(--fe-accent);outline-offset:2px}
button,select,input,textarea{font:inherit;color:inherit}
.topbar{position:sticky;top:0;z-index:40;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 18px;background:var(--fe-surface);border-bottom:1px solid var(--fe-border);flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:15px}
.brand-dot{width:10px;height:10px;border-radius:999px;background:var(--fe-accent);display:inline-block}
.nav-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pill-btn{border:1px solid var(--fe-border);background:var(--fe-surface-2);color:var(--fe-fg);border-radius:8px;padding:6px 11px;cursor:pointer;font-size:13px;font-weight:600;text-decoration:none}
.pill-btn[aria-pressed="true"],.pill-btn.primary{background:var(--fe-accent);color:var(--fe-accent-ink);border-color:var(--fe-accent)}
.shell{display:grid;grid-template-columns:minmax(0,1fr) 390px;gap:18px;max-width:1440px;margin:0 auto;padding:18px}
@media (max-width:1060px){.shell{grid-template-columns:minmax(0,1fr)}.agent-rail{display:none}.drawer-btn{display:inline-flex}}
@media (min-width:1061px){.drawer-btn{display:none}}
.card{background:var(--fe-surface);border:1px solid var(--fe-border);border-radius:var(--fe-radius);padding:16px;margin-bottom:14px}
.hero{display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center}
@media (max-width:640px){.hero{grid-template-columns:1fr}}
.hero h1{margin:0 0 4px;font-size:21px}
.meta{color:var(--fe-muted);font-size:13px}
.prob-bar{height:10px;border-radius:999px;background:var(--fe-surface-2);overflow:hidden;margin:10px 0 6px;border:1px solid var(--fe-border)}
.prob-fill{height:100%;background:var(--fe-accent);transition:width .2s ease}
.kpi-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px}
.kpi{background:var(--fe-surface-2);border:1px solid var(--fe-border);border-radius:8px;padding:8px 12px;min-width:120px}
.kpi .lbl{font-size:11px;color:var(--fe-muted);text-transform:uppercase;letter-spacing:.04em}
.kpi .val{font-size:18px;font-weight:800;font-variant-numeric:tabular-nums}
.tabs{display:flex;gap:6px;border-bottom:1px solid var(--fe-border);margin:14px 0 12px;overflow-x:auto}
.tabs button[role="tab"]{border:none;border-bottom:2px solid transparent;background:transparent;padding:9px 13px;cursor:pointer;font-weight:600;color:var(--fe-muted);white-space:nowrap}
.tabs button[role="tab"][aria-selected="true"]{color:var(--fe-accent);border-bottom-color:var(--fe-accent)}
.table-wrapper{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{width:100%;border-collapse:collapse;font-size:13.5px;font-variant-numeric:tabular-nums}
th,td{padding:8px 10px;border-bottom:1px solid var(--fe-border);text-align:left;white-space:nowrap}
th{color:var(--fe-muted);font-size:12px;text-transform:uppercase;letter-spacing:.03em}
.num{text-align:right}
.tag{display:inline-block;padding:2px 7px;border-radius:999px;font-size:11px;font-weight:700;background:var(--fe-surface-2);border:1px solid var(--fe-border)}
.tag.p0,.tag.OUT,.tag.SELL{border-color:var(--fe-danger);color:var(--fe-danger)}
.tag.p1,.tag.Q{border-color:var(--fe-warn);color:var(--fe-warn)}
.tag.BUY,.tag.OK{border-color:var(--fe-ok);color:var(--fe-ok)}
.action-item{border:1px solid var(--fe-border);border-left:4px solid var(--fe-accent);border-radius:8px;padding:11px 13px;margin-bottom:10px;background:var(--fe-surface-2)}
.action-item.p0{border-left-color:var(--fe-danger)}
.action-item.p1{border-left-color:var(--fe-warn)}
.action-head{display:flex;justify-content:space-between;gap:10px;align-items:baseline;flex-wrap:wrap}
.action-title{font-weight:700;font-size:14.5px;margin:4px 0}
details.why{margin-top:6px;font-size:13px;color:var(--fe-muted)}
details.why summary{cursor:pointer;color:var(--fe-fg);font-weight:600}
.cite{font-family:var(--fe-mono);font-size:11.5px;color:var(--fe-info)}
.agent-box{background:var(--fe-surface);border:1px solid var(--fe-border);border-radius:var(--fe-radius);display:flex;flex-direction:column;height:calc(100dvh - 90px);position:sticky;top:68px}
.agent-head{padding:11px 13px;border-bottom:1px solid var(--fe-border);display:flex;flex-direction:column;gap:8px}
.agent-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.agent-feed{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:9px}
.msg{padding:9px 11px;border-radius:8px;font-size:13px;white-space:pre-wrap;word-break:break-word;line-height:1.45}
.msg.user{background:var(--fe-accent);color:var(--fe-accent-ink);align-self:flex-end;max-width:88%;font-weight:600}
.msg.assistant{background:var(--fe-surface-2);border:1px solid var(--fe-border);font-family:var(--fe-mono);font-size:12px}
.msg.err{background:var(--fe-surface-2);border:1px solid var(--fe-danger);color:var(--fe-danger);font-family:var(--fe-mono);font-size:12px}
.chips{display:flex;gap:6px;flex-wrap:wrap;padding:6px 12px;border-top:1px solid var(--fe-border)}
.chip{font-size:11.5px;padding:4px 8px;border-radius:999px;border:1px solid var(--fe-border);background:var(--fe-surface-2);cursor:pointer}
.agent-form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--fe-border);align-items:flex-end}
.agent-input{flex:1;resize:none;field-sizing:content;min-height:38px;max-height:120px;padding:8px 10px;border-radius:8px;border:1px solid var(--fe-border);background:var(--fe-bg)}
dialog.fe-modal{background:var(--fe-surface);color:var(--fe-fg);border:1px solid var(--fe-border);border-radius:12px;padding:16px;width:min(540px,92vw);max-height:80dvh}
dialog.fe-modal::backdrop{background:rgba(0,0,0,.65)}
dialog.fe-drawer{margin:0 0 0 auto;height:100dvh;max-height:100dvh;width:min(420px,96vw);background:var(--fe-surface);color:var(--fe-fg);border:none;border-left:1px solid var(--fe-border);padding:0}
dialog.fe-drawer .agent-box{height:100dvh;position:static;border:none;border-radius:0}
`;
}
