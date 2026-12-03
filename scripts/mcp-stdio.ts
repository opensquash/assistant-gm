#!/usr/bin/env bun
// Stdio JSON-RPC 2.0 MCP bridge for Antigravity, Claude Code, and Cursor.
// Forwards to SGM_URL/engine/mcp if set and reachable, else falls back locally to DATA_DIR.

import { handleMcpRpc, type JsonRpcReq } from "../src/mcp/server.ts";

const REMOTE_URL = (process.env.SGM_URL || process.env.AGM_URL)?.replace(/\/+$/, "");

async function dispatch(req: JsonRpcReq): Promise<Record<string, unknown> | null> {
  if (REMOTE_URL) {
    try {
      const res = await fetch(`${REMOTE_URL}/engine/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 202 || req.id === undefined) return null;
      if (res.ok) return (await res.json()) as Record<string, unknown>;
    } catch {
      // Transparent local fallback when remote engine is offline.
    }
  }
  return handleMcpRpc(req);
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", async (chunk: string) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop() ?? "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const req = JSON.parse(trimmed) as JsonRpcReq;
      if (req.id === undefined) {
        await dispatch(req);
        continue;
      }
      const resp = await dispatch(req);
      if (resp !== null) {
        process.stdout.write(JSON.stringify(resp) + "\n");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: msg } }) + "\n");
    }
  }
});
