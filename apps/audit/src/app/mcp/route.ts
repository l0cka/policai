import { NextResponse } from 'next/server';
import { handleMcpJsonRpcRequest } from '@/lib/agent-mcp';
import {
  API_UPGRADE_URL,
  authenticateBearerRequest,
  checkAuditApiRateLimit,
  QuotaExceededError,
} from '@/lib/api-keys';
import { AuthError } from '@/lib/auth';
import { withDb, withDbTransaction } from '@/lib/db';

const MCP_CORS_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'private, no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: MCP_CORS_HEADERS,
  });
}

export async function GET() {
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32000,
        message: 'Stateless Streamable HTTP MCP endpoint accepts POST requests only.',
      },
    },
    {
      status: 405,
      headers: {
        ...MCP_CORS_HEADERS,
        Allow: 'POST, OPTIONS',
      },
    },
  );
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateBearerRequest(request, null, {
      checkQuota: false,
    });

    const limited = await checkAuditApiRateLimit(request, auth.orgId);
    if (limited) {
      const headers = new Headers(limited.headers);
      for (const [key, value] of Object.entries(MCP_CORS_HEADERS)) {
        headers.set(key, value);
      }
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32029,
            message: 'Too many requests. Wait a moment, then try again.',
          },
        },
        { status: 429, headers },
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = await request.json();
    } catch {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32700,
            message: 'Parse error: invalid JSON request body.',
          },
        },
        { status: 400, headers: MCP_CORS_HEADERS },
      );
    }

    const appOrigin = new URL(request.url).origin;
    const dispatched = await handleMcpJsonRpcRequest({
      body: parsedBody,
      auth,
      runQuery: withDb,
      runTransaction: withDbTransaction,
      appOrigin,
    });

    if (dispatched.body === null) {
      return new NextResponse(null, {
        status: dispatched.httpStatus,
        headers: MCP_CORS_HEADERS,
      });
    }

    return NextResponse.json(dispatched.body, {
      status: dispatched.httpStatus,
      headers: MCP_CORS_HEADERS,
    });
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32029,
            message: error.message,
            data: {
              metric: error.metric,
              limit: error.limit,
              used: error.used,
              plan: error.plan,
              upgradeUrl: API_UPGRADE_URL,
            },
          },
        },
        { status: 429, headers: MCP_CORS_HEADERS },
      );
    }
    if (error instanceof AuthError) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: error.status === 401 ? -32001 : -32003,
            message: error.message,
          },
        },
        { status: error.status, headers: MCP_CORS_HEADERS },
      );
    }
    console.error(error);
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32603,
          message: 'Something went wrong on our side. Please try again.',
        },
      },
      { status: 500, headers: MCP_CORS_HEADERS },
    );
  }
}
