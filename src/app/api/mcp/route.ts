import { NextResponse } from 'next/server';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { authenticateApiKey } from '@/lib/apiKey';
import { resolveDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';
import { checkRateLimit } from '@/lib/rateLimit';
import { collectConfiguredSelfHosts, validateSameOrigin } from '@/lib/security';
import { createChaosMcpServer } from '@/lib/mcp/server';
import { extractEdgeMetadata } from '@/lib/services/chaosTokens';

const mcpHandler = createMcpHandler(
  (ctx) => {
    const extra = (ctx.authInfo?.extra ?? {}) as {
      userId?: string;
      apiKeyHash?: string;
      jwtSalt?: number;
      dataPlaneUrl?: string;
      requestSelfHosts?: string[];
    };
    if (!extra.userId) {
      throw new Error('Unauthorized: missing userId in MCP auth context');
    }
    const edgeMeta = ctx.requestInfo ? extractEdgeMetadata(ctx.requestInfo.headers) : undefined;
    return createChaosMcpServer({
      userId: extra.userId,
      edgeMeta,
      expectedApiKeyHash: extra.apiKeyHash,
      expectedJwtSalt: extra.jwtSalt,
      dataPlaneUrl: extra.dataPlaneUrl,
      requestSelfHosts: extra.requestSelfHosts
    });
  },
  {
    legacy: 'stateless'
  }
);

function methodNotAllowedResponse() {
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Panic Design MCP operates in stateless Streamable HTTP POST mode.'
      },
      id: null
    },
    {
      status: 405,
      headers: { Allow: 'POST' }
    }
  );
}

export async function GET() {
  return methodNotAllowedResponse();
}

export async function DELETE() {
  return methodNotAllowedResponse();
}

export async function POST(req: Request) {
  try {
    // Browser CSRF / DNS rebinding guard: enforce same-origin whenever Origin or Referer is present.
    const hasBrowserOrigin = Boolean(req.headers.get('origin') || req.headers.get('referer'));
    if (hasBrowserOrigin && !validateSameOrigin(req)) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Forbidden: Cross-origin browser request blocked.' },
          id: null
        },
        { status: 403 }
      );
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Unsupported Media Type: Content-Type must be application/json' },
          id: null
        },
        { status: 415 }
      );
    }

    const user = await authenticateApiKey(req.headers.get('authorization'));
    if (!user) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: 'Unauthorized: Valid Developer API Key required in Authorization: Bearer pd_live_...'
          },
          id: null
        },
        {
          status: 401,
          headers: { 'WWW-Authenticate': 'Bearer realm="Panic Design MCP"' }
        }
      );
    }

    const rate = checkRateLimit(`mcp:${user.id}`, 60, 60000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32029,
            message: `Rate limit exceeded. Try again in ${Math.ceil(rate.resetMs / 1000)} seconds.`
          },
          id: null
        },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(rate.resetMs / 1000)) }
        }
      );
    }

    const resolvedGateway = resolveDataPlaneBaseUrl();
    if (!resolvedGateway.ok) {
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: { code: -32603, message: `Server misconfiguration: ${resolvedGateway.error}` },
          id: null
        },
        { status: 500 }
      );
    }

    const requestSelfHosts = Array.from(collectConfiguredSelfHosts(undefined, req));

    return await mcpHandler.fetch(req, {
      authInfo: {
        token: 'api_key',
        clientId: user.id,
        scopes: ['mcp'],
        extra: {
          userId: user.id,
          apiKeyHash: user.apiKeyHash ?? undefined,
          jwtSalt: typeof user.jwtSalt === 'number' ? user.jwtSalt : undefined,
          dataPlaneUrl: resolvedGateway.url,
          requestSelfHosts
        }
      }
    });
  } catch (error) {
    console.error('MCP Endpoint Error:', error);
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null
      },
      { status: 500 }
    );
  }
}
