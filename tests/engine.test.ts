import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeDemoData } from "../src/demo.ts";
import { handleMcpRpc } from "../src/mcp/server.ts";
import { createHandler } from "../src/serve.ts";

const ROOT = resolve(import.meta.dir, "..");
const EXT = join(ROOT, "extension");

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walkTs(p));
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

function pngDims(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("Assistant GM", () => {
  const workDir = mkdtempSync(join(tmpdir(), "fe-oss-test-"));
  const snap = writeDemoData(workDir);
  const handle = createHandler(workDir);

  test("demo fixture generates valid snapshot.json with 2 leagues", () => {
    expect(existsSync(join(workDir, "snapshot.json"))).toBe(true);
    expect(snap.leagues.length).toBe(2);
    expect(snap.runbook.open.length).toBeGreaterThan(0);
  });

  test("MCP JSON-RPC initialize, tools/list, and all 6 read-only cited tools work", () => {
    const init = handleMcpRpc({ jsonrpc: "2.0", id: 1, method: "initialize" }, workDir) as any;
    expect(init.result.serverInfo.name).toBe("assistant-gm");

    const list = handleMcpRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, workDir) as any;
    expect(list.result.tools.map((t: any) => t.name)).toEqual([
      "runbook", "trades", "rival", "market", "odds", "player",
    ]);

    for (const [name, args] of [
      ["runbook", {}],
      ["trades", { league: "dynasty" }],
      ["rival", { manager: "Pine" }],
      ["market", { league: "dynasty" }],
      ["odds", {}],
      ["player", { query: "Allen" }],
    ] as const) {
      const res = handleMcpRpc(
        { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name, arguments: args } },
        workDir,
      ) as any;
      expect(res.result.isError).toBeFalsy();
      expect(res.result.content[0].text).toContain("@2026-11-26T16:00:00Z]");
    }
  });

  test("HTTP server serves /playbook, /healthz, /engine/api, /engine/agent.js, /engine/mcp and enforces 405 read-only", async () => {
    const h = await handle(new Request("http://localhost/healthz"));
    expect(h.status).toBe(200);
    expect(await h.json()).toEqual({ ok: true, name: "assistant-gm", readOnly: true });

    const pb = await handle(new Request("http://localhost/playbook?league=dynasty"));
    expect(pb.status).toBe(200);
    const html = await pb.text();
    expect(html).toContain("River City Dynasty");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('closedby="any"');
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);

    const jsRes = await handle(new Request("http://localhost/engine/agent.js"));
    expect(jsRes.status).toBe(200);
    const js = await jsRes.text();
    expect(js).not.toContain("innerHTML");
    expect(js).toContain("isComposing");

    const api = await (await handle(new Request("http://localhost/engine/api"))).json();
    expect(api.readOnly).toBe(true);
    expect(api.leagues.length).toBe(2);

    const postMcp = await handle(
      new Request("http://localhost/engine/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(postMcp.status).toBe(200);
    expect(postMcp.headers.get("access-control-allow-origin")).toBeNull();

    const mut = await handle(new Request("http://localhost/playbook", { method: "POST" }));
    expect(mut.status).toBe(405);
  });

  test("MCP HTTP security: strict Origin allowlist (403), bounded body (413), 202 notifications, protocolVersion negotiation", async () => {
    for (const badOrigin of ["https://evil.example", "null", "http://127.0.0.1.evil.example"]) {
      const postRes = await handle(
        new Request("http://127.0.0.1/engine/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", origin: badOrigin },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
      );
      expect(postRes.status).toBe(403);

      const optRes = await handle(
        new Request("http://127.0.0.1/engine/mcp", {
          method: "OPTIONS",
          headers: { origin: badOrigin },
        }),
      );
      expect(optRes.status).toBe(403);
    }

    const okOrigin = "http://127.0.0.1:5173";
    const initRes = await handle(
      new Request("http://127.0.0.1/engine/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", origin: okOrigin },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-11-25" },
        }),
      }),
    );
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get("access-control-allow-origin")).toBe(okOrigin);
    expect(((await initRes.json()) as any).result.protocolVersion).toBe("2025-11-25");

    const notifRes = await handle(
      new Request("http://127.0.0.1/engine/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
    );
    expect(notifRes.status).toBe(202);
    expect(await notifRes.text()).toBe("");

    const bigBody = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { pad: "x".repeat(70000) } });
    const bigRes = await handle(
      new Request("http://127.0.0.1/engine/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bigBody,
      }),
    );
    expect(bigRes.status).toBe(413);

    const badJsonRes = await handle(
      new Request("http://127.0.0.1/engine/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not valid json",
      }),
    );
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as any).error.code).toBe(-32700);
  });

  test("src/ has zero bare npm package imports (container runs without node_modules)", () => {
    for (const file of walkTs(join(ROOT, "src"))) {
      const code = readFileSync(file, "utf8");
      const matches = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      for (const spec of matches) {
        const ok = spec.startsWith(".") || spec.startsWith("node:") || spec.startsWith("bun");
        expect(ok).toBe(true);
      }
    }
  });

  test("MV3 Chrome extension template has valid manifest, exact PNG IHDR icons, and clean syntax", () => {
    const manifest = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(expect.arrayContaining(["sidePanel", "storage", "contextMenus", "alarms"]));
    expect(manifest.permissions).not.toContain("tabs");
    expect(manifest.permissions).not.toContain("activeTab");
    for (const [sizeStr, rel] of Object.entries(manifest.icons as Record<string, string>)) {
      const abs = join(EXT, rel);
      expect(existsSync(abs)).toBe(true);
      expect(pngDims(abs)).toEqual({ width: Number(sizeStr), height: Number(sizeStr) });
    }
    const sw = readFileSync(join(EXT, "service-worker.js"), "utf8");
    const sp = readFileSync(join(EXT, "sidepanel/sidepanel.js"), "utf8");
    expect(sw).toContain("openPanelOnActionClick: true");
    expect(sw).not.toContain("setTimeout");
    expect(sp).not.toContain("innerHTML");
    const tr = new Bun.Transpiler({ loader: "js" });
    expect(() => tr.transformSync(sw)).not.toThrow();
    expect(() => tr.transformSync(sp)).not.toThrow();
    rmSync(workDir, { recursive: true, force: true });
  });
});
