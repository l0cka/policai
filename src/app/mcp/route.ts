import { NextResponse } from "next/server";
import { MAX_JSON_BODY_BYTES, readBoundedJson } from "@/lib/bounded-json-body";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import {
  callPublicMcpTool,
  isPublicMcpToolName,
} from "@/mcp/public-direct-handlers";
import { PUBLIC_MCP_TOOLS, PUBLIC_REGISTER_NOTICE } from "@/mcp/public-tools";

export const dynamic = "force-dynamic";

const PROTOCOL_VERSION = "2025-06-18";
const SERVER_INFO = { name: "policai", version: "1.0.0" } as const;
const PUBLIC_ORIGIN = process.env.POLICAI_CORS_ORIGIN || "*";

interface RpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

function corsHeaders(cacheControl = "no-store"): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": PUBLIC_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id",
    "Cache-Control": cacheControl,
  };
}

function applyCors(
  response: NextResponse,
  cacheControl = "no-store",
): NextResponse {
  for (const [key, value] of Object.entries(corsHeaders(cacheControl))) {
    response.headers.set(key, value);
  }
  return response;
}

function reply(id: RpcRequest["id"], result: unknown) {
  return applyCors(
    NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result }),
  );
}

function fail(id: RpcRequest["id"], code: number, message: string) {
  return applyCors(
    NextResponse.json({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    }),
  );
}

function isValidRpcId(value: unknown): value is string | number | null {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("public, max-age=86400"),
  });
}

export function GET() {
  return applyCors(
    NextResponse.json(
      {
        error:
          "Stateless Streamable HTTP MCP endpoint accepts POST JSON-RPC 2.0 requests only.",
        success: false,
      },
      { status: 405, headers: { Allow: "POST, OPTIONS" } },
    ),
  );
}

export async function POST(request: Request) {
  const limited = await checkRateLimit(request, RATE_LIMITS.publicApi);
  if (limited) return applyCors(limited, "no-store");

  const parsedBody = await readBoundedJson(request, MAX_JSON_BODY_BYTES);
  if (!parsedBody.ok) {
    return parsedBody.reason === "too_large"
      ? fail(null, -32600, "Request too large")
      : fail(null, -32700, "Parse error");
  }

  const raw = parsedBody.value;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fail(null, -32600, "Invalid request");
  }

  const body = raw as RpcRequest;
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return fail(
      isValidRpcId(body.id) ? body.id : null,
      -32600,
      "Invalid request",
    );
  }

  if (body.id !== undefined && !isValidRpcId(body.id)) {
    return fail(null, -32600, "Invalid request id");
  }

  if (body.method === "notifications/initialized") {
    if (body.id === undefined) {
      return new NextResponse(null, { status: 202, headers: corsHeaders() });
    }
    return reply(body.id, {});
  }

  if (body.id === undefined) {
    return new NextResponse(null, { status: 202, headers: corsHeaders() });
  }

  switch (body.method) {
    case "initialize":
      return reply(body.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions: PUBLIC_REGISTER_NOTICE,
      });

    case "ping":
      return reply(body.id, {});

    case "tools/list":
      return reply(body.id, { tools: PUBLIC_MCP_TOOLS });

    case "tools/call": {
      const toolName =
        typeof body.params?.name === "string" ? body.params.name : "";
      if (!toolName || !isPublicMcpToolName(toolName)) {
        return fail(body.id, -32602, "Unknown tool");
      }
      try {
        const outcome = await callPublicMcpTool(
          toolName,
          body.params?.arguments,
        );
        if (!outcome.ok) {
          return reply(body.id, {
            isError: true,
            content: [{ type: "text", text: outcome.error }],
          });
        }
        return reply(body.id, {
          content: [
            { type: "text", text: JSON.stringify(outcome.data, null, 2) },
          ],
          structuredContent: outcome.data,
        });
      } catch (error) {
        console.error(`Public MCP tool error (${toolName}):`, error);
        return reply(body.id, {
          isError: true,
          content: [{ type: "text", text: "Tool execution failed." }],
        });
      }
    }

    default:
      return fail(body.id, -32601, "Method not found");
  }
}
