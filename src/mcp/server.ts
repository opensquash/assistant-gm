import { DATA_DIR } from "../config.ts";
import { callMcpTool, TOOL_DEFS } from "./tools.ts";

export interface JsonRpcReq {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-03-26", "2024-11-05"] as const;

export function handleMcpRpc(body: JsonRpcReq, dir = DATA_DIR): Record<string, unknown> | null {
  if (body.id === undefined) {
    return null;
  }

  const id = body.id;
  const method = body.method ?? "";

  if (method === "initialize") {
    const requested = typeof body.params?.protocolVersion === "string" ? body.params.protocolVersion : undefined;
    const protocolVersion =
      requested && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "assistant-gm", version: "0.1.0" },
      },
    };
  }

  if (method === "notifications/initialized") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOL_DEFS } };
  }

  if (method === "tools/call") {
    const name = String(body.params?.name ?? "");
    const args = (body.params?.arguments ?? {}) as Record<string, unknown>;
    const result = callMcpTool(name, args, dir);
    return { jsonrpc: "2.0", id, result };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
