import { DATA_DIR, DEFAULT_HOST, DEFAULT_PORT, loadLeagues, loadStrategy } from "./config.ts";
import { handleMcpRpc, type JsonRpcReq } from "./mcp/server.ts";
import { loadSnapshot } from "./mcp/tools.ts";
import { agentClientJs } from "./web/agent.ts";
import { renderPlaybookHtml } from "./web/playbook.ts";

export const MAX_MCP_BODY_BYTES = 65536;

export function isTrustedOrigin(origin: string | null): boolean {
  if (origin === null) return true;
  if (origin === "null" || origin.trim() === "") return false;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol === "chrome-extension:") {
    return /^[a-z0-9_-]{16,64}$/i.test(u.hostname) && origin === `chrome-extension://${u.hostname}`;
  }
  if (u.protocol === "http:") {
    if (
      u.username !== "" ||
      u.password !== "" ||
      u.pathname !== "/" ||
      u.search !== "" ||
      u.hash !== "" ||
      u.origin !== origin
    ) {
      return false;
    }
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
  }
  return false;
}

function mcpHeaders(origin: string | null, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "cache-control": "no-store",
    ...(origin !== null ? { "access-control-allow-origin": origin, vary: "Origin" } : {}),
    ...extra,
  };
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request body exceeds 65536 byte limit");
  }
}

async function readBoundedBody(req: Request, maxBytes: number): Promise<string> {
  const clHeader = req.headers.get("content-length");
  if (clHeader !== null) {
    const trimmed = clHeader.trim();
    if (/^\d+$/.test(trimmed) && Number(trimmed) > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export function createHandler(dir = DATA_DIR) {
  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    // Strictly read-only: only POST /engine/mcp (and CORS preflight) accepts POST.
    if (req.method === "OPTIONS" && path === "/engine/mcp") {
      const origin = req.headers.get("origin");
      if (!isTrustedOrigin(origin)) {
        return new Response("Forbidden origin", {
          status: 403,
          headers: { "cache-control": "no-store", vary: "Origin" },
        });
      }
      return new Response(null, {
        status: 204,
        headers: mcpHeaders(origin, {
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type",
        }),
      });
    }

    if (path === "/engine/mcp") {
      if (req.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST, OPTIONS" } });
      }
      const origin = req.headers.get("origin");
      if (!isTrustedOrigin(origin)) {
        return new Response("Forbidden origin", {
          status: 403,
          headers: { "cache-control": "no-store", vary: "Origin" },
        });
      }
      let raw: string;
      try {
        raw = await readBoundedBody(req, MAX_MCP_BODY_BYTES);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          return Response.json(
            { jsonrpc: "2.0", id: null, error: { code: -32600, message: err.message } },
            { status: 413, headers: mcpHeaders(origin) },
          );
        }
        return Response.json(
          { jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } },
          { status: 400, headers: mcpHeaders(origin) },
        );
      }

      let body: JsonRpcReq;
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return Response.json(
            { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request object" } },
            { status: 400, headers: mcpHeaders(origin) },
          );
        }
        body = parsed as JsonRpcReq;
      } catch (err) {
        return Response.json(
          { jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } },
          { status: 400, headers: mcpHeaders(origin) },
        );
      }

      const result = handleMcpRpc(body, dir);
      if (result === null) {
        return new Response(null, { status: 202, headers: mcpHeaders(origin) });
      }
      return Response.json(result, { headers: mcpHeaders(origin) });
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method Not Allowed (read-only engine)", {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    }

    if (path === "/healthz") {
      return Response.json(
        { ok: true, name: "assistant-gm", readOnly: true },
        { headers: { "cache-control": "no-store" } },
      );
    }

    if (path === "/engine/agent.js") {
      return new Response(agentClientJs(), {
        headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }

    if (path === "/engine/strategy.json") {
      return Response.json(loadStrategy(), { headers: { "cache-control": "no-cache" } });
    }

    if (path === "/engine/api") {
      const snap = loadSnapshot(dir);
      const leagues = loadLeagues();
      return Response.json(
        {
          name: "assistant-gm",
          readOnly: true,
          stamp: snap.stamp,
          leagues: leagues.leagues.map((l) => ({ key: l.key, name: l.name, leagueId: l.leagueId, format: l.format })),
          endpoints: {
            playbook: "/playbook",
            mcp: "/engine/mcp",
            strategy: "/engine/strategy.json",
            snapshot: "/engine/snapshot.json",
            healthz: "/healthz",
          },
        },
        { headers: { "cache-control": "no-cache" } },
      );
    }

    if (path === "/engine/snapshot.json") {
      return Response.json(loadSnapshot(dir), { headers: { "cache-control": "no-cache" } });
    }

    if (path === "/" || path === "/playbook") {
      const snap = loadSnapshot(dir);
      const league = url.searchParams.get("league") || undefined;
      return new Response(renderPlaybookHtml(snap, league), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
      });
    }

    return new Response("Not Found", { status: 404 });
  };
}

export function startServer(port = DEFAULT_PORT, dir = DATA_DIR, host = DEFAULT_HOST) {
  const server = Bun.serve({
    hostname: host,
    port,
    fetch: createHandler(dir),
  });
  console.log(`Assistant GM serving http://${server.hostname || host}:${server.port}/playbook (DATA_DIR=${dir})`);
  return server;
}
