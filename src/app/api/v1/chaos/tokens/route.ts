import { NextResponse } from 'next/server';
import { authenticateApiKey } from '@/lib/apiKey';
import { collectConfiguredSelfHosts } from '@/lib/security';
import {
  extractEdgeMetadata,
  listChaosTokensForUser,
  mintChaosTokenForUser
} from '@/lib/services/chaosTokens';

export async function GET(req: Request) {
  try {
    const user = await authenticateApiKey(req.headers.get('authorization'));
    if (!user) {
      return NextResponse.json({
        error: 'UNAUTHORIZED',
        message: 'Valid API key required in Authorization: Bearer pd_live_...'
      }, { status: 401 });
    }

    const result = await listChaosTokensForUser(
      user.id,
      typeof user.jwtSalt === 'number' ? user.jwtSalt : undefined
    );
    return NextResponse.json(result);
  } catch (error) {
    console.error('Agent List Tokens Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await authenticateApiKey(req.headers.get('authorization'));
    if (!user) {
      return NextResponse.json({
        error: 'UNAUTHORIZED',
        message: 'Valid API key required in Authorization: Bearer pd_live_...'
      }, { status: 401 });
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const result = await mintChaosTokenForUser({
      userId: user.id,
      targetHost: body?.targetHost,
      scope: body?.scope,
      fault: body?.fault,
      latency: body?.latency,
      jitter: body?.jitter,
      distribution: body?.distribution,
      packetLoss: body?.packetLoss,
      mutilationStrategy: body?.mutilationStrategy,
      customTtl: body?.customTtl,
      edgeMeta: extractEdgeMetadata(req.headers),
      expectedApiKeyHash: user.apiKeyHash ?? undefined,
      expectedJwtSalt: typeof user.jwtSalt === 'number' ? user.jwtSalt : undefined,
      requestSelfHosts: collectConfiguredSelfHosts(undefined, req)
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          message: result.message,
          ...(result.activeTokens ? { activeTokens: result.activeTokens } : {})
        },
        {
          status: result.status,
          ...(result.retryAfterSeconds ? { headers: { 'Retry-After': String(result.retryAfterSeconds) } } : {})
        }
      );
    }

    return NextResponse.json(result.data);
  } catch (error) {
    console.error('Agent Mint Token Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
