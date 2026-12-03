import { describe, it, expect, vi, beforeEach } from 'vitest';
import { _clearRateLimitStore } from '../src/lib/rateLimit';

const mockAuth = vi.fn().mockResolvedValue(null);
const mockAuthenticateApiKey = vi.fn();
const mockCheckAndUpdateQuota = vi.fn();
const mockRefundQuota = vi.fn();
const mockResolveHostIps = vi.fn();
const mockTokenFindMany = vi.fn();
const mockTokenCreate = vi.fn();
const mockTokenFindFirst = vi.fn();
const mockTokenUpdate = vi.fn();
const mockTokenUpdateMany = vi.fn();
const mockChaosLogCreate = vi.fn();
const mockChaosLogFindMany = vi.fn();
const mockChaosLogCount = vi.fn();
const mockUserFindUnique = vi.fn();
const mockUserFindFirst = vi.fn();
const mockUserUpdate = vi.fn();
const mockTransaction = vi.fn();

vi.mock('@/auth', () => ({
  auth: () => mockAuth()
}));

vi.mock('@/lib/apiKey', () => ({
  authenticateApiKey: (auth: string | null) => mockAuthenticateApiKey(auth)
}));

vi.mock('@/lib/quota', () => ({
  checkAndUpdateQuota: (id: string) => mockCheckAndUpdateQuota(id),
  refundQuota: (id: string, dt?: Date) => mockRefundQuota(id, dt)
}));

vi.mock('@/lib/security', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/security')>('../src/lib/security');
  return {
    ...actual,
    resolveHostIps: (...args: unknown[]) => mockResolveHostIps(...args)
  };
});

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    token: {
      findMany: mockTokenFindMany,
      create: mockTokenCreate,
      findFirst: mockTokenFindFirst,
      update: mockTokenUpdate,
      updateMany: mockTokenUpdateMany
    },
    chaosLog: {
      create: mockChaosLogCreate,
      findMany: mockChaosLogFindMany,
      count: mockChaosLogCount
    },
    user: {
      findUnique: mockUserFindUnique,
      findFirst: mockUserFindFirst,
      update: mockUserUpdate
    },
    $transaction: mockTransaction
  })
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      CHAOS_JWT_SECRET: 'test-mcp-chaos-jwt-secret-at-least-32-chars'
    }
  })
}));

async function parseMcpRpcResponse(res: Response): Promise<Record<string, any>> {
  const ct = res.headers.get('content-type') || '';
  const text = await res.text();
  if (ct.includes('text/event-stream')) {
    const dataLines = text
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim())
      .filter(Boolean);
    const lastPayload = dataLines[dataLines.length - 1];
    return JSON.parse(lastPayload);
  }
  return JSON.parse(text);
}

function buildMcpPostRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://panic.andrewwangdev.com/api/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer pd_live_mcp_test_key_1234567890',
      'cf-ray': 'ray_mcp_1-NRT',
      ...headers
    },
    body: JSON.stringify(body)
  });
}

describe('Remote MCP Endpoint (/api/mcp) & Tool Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _clearRateLimitStore();
    mockAuthenticateApiKey.mockResolvedValue({ id: 'user_mcp_1', username: 'mcp_dev', email: 'dev@example.com' });
    mockCheckAndUpdateQuota.mockResolvedValue({ allowed: true });
    mockRefundQuota.mockResolvedValue(undefined);
    mockResolveHostIps.mockResolvedValue({ ips: ['93.184.216.34'], primaryIp: '93.184.216.34', error: false });
    mockTokenFindMany.mockResolvedValue([]);
    mockTokenCreate.mockImplementation(async ({ data }: any) => ({
      id: 'tok_mcp_123',
      ...data,
      createdAt: new Date()
    }));
    mockTokenUpdate.mockResolvedValue({});
    mockTokenUpdateMany.mockResolvedValue({ count: 2 });
    mockUserFindUnique.mockResolvedValue({ jwtSalt: 1 });
    mockUserFindFirst.mockResolvedValue({
      id: 'user_mcp_1',
      githubId: 12345,
      dailyQuota: 4,
      hourlyQuota: 2,
      lastQuotaReset: new Date()
    });
    mockUserUpdate.mockResolvedValue({ id: 'user_mcp_1' });
    mockChaosLogCreate.mockResolvedValue({ id: 'log_mcp_1' });
    mockChaosLogFindMany.mockResolvedValue([]);
    mockChaosLogCount.mockResolvedValue(0);
    mockTransaction.mockImplementation((ops: any[]) => Promise.all(ops));
  });

  it('rejects GET and DELETE with 405 Method Not Allowed', async () => {
    const { GET, DELETE } = await import('../src/app/api/mcp/route');
    const getRes = await GET();
    const delRes = await DELETE();

    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST');
    expect(delRes.status).toBe(405);
  });

  it('enforces Content-Type 415, Bearer Auth 401, cross-origin browser 403, and burst rate limit 429', async () => {
    const { POST } = await import('../src/app/api/mcp/route');

    // 403 Cross-Origin Browser Request
    const crossOriginReq = new Request('https://panic.andrewwangdev.com/api/mcp', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.com',
        host: 'panic.andrewwangdev.com',
        'content-type': 'application/json',
        authorization: 'Bearer pd_live_mcp_test_key_1234567890'
      },
      body: '{}'
    });
    expect((await POST(crossOriginReq)).status).toBe(403);

    // 415 Non-JSON
    const badCtReq = new Request('https://panic.andrewwangdev.com/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        authorization: 'Bearer pd_live_mcp_test_key_1234567890'
      },
      body: 'hello'
    });
    expect((await POST(badCtReq)).status).toBe(415);

    // 401 Missing / Invalid API Key
    mockAuthenticateApiKey.mockResolvedValueOnce(null);
    const res401 = await POST(buildMcpPostRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    expect(res401.status).toBe(401);
    expect(res401.headers.get('www-authenticate')).toContain('Bearer');

    // 429 Burst Rate Limit (>60 requests / min)
    for (let i = 0; i < 60; i++) {
      await POST(buildMcpPostRequest({ jsonrpc: '2.0', id: i + 10, method: 'ping' }));
    }
    const res429 = await POST(buildMcpPostRequest({ jsonrpc: '2.0', id: 999, method: 'ping' }));
    expect(res429.status).toBe(429);
  });

  it('completes initialize, tools/list, resources, and prompts discovery', async () => {
    const { POST } = await import('../src/app/api/mcp/route');

    // 1. initialize
    const initRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'vitest-mcp-client', version: '1.0.0' }
        }
      })
    );
    expect(initRes.status).toBe(200);
    const initJson = await parseMcpRpcResponse(initRes);
    expect(initJson.result.serverInfo.name).toBe('panic-design-mcp-server');

    // 2. tools/list
    const toolsRes = await POST(
      buildMcpPostRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    );
    expect(toolsRes.status).toBe(200);
    const toolsJson = await parseMcpRpcResponse(toolsRes);
    const toolNames = toolsJson.result.tools.map((t: any) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'panic_mint_chaos_token',
        'panic_list_chaos_tokens',
        'panic_revoke_chaos_token',
        'panic_revoke_all_chaos_tokens',
        'panic_get_quota_status',
        'panic_query_audit_logs'
      ])
    );

    // 3. resources/list & resources/read
    const resRead = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'resources/read',
        params: { uri: 'panic://specs/fault-matrix' }
      })
    );
    expect(resRead.status).toBe(200);
    const resJson = await parseMcpRpcResponse(resRead);
    expect(resJson.result.contents[0].text).toContain('gateway.andrewwangdev.com');

    // 4. prompts/get
    const promptRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'prompts/get',
        params: {
          name: 'chaos_resilience_experiment',
          arguments: { targetHost: 'api.example.com', faultScenario: '502 Bad Gateway' }
        }
      })
    );
    expect(promptRes.status).toBe(200);
    const promptJson = await parseMcpRpcResponse(promptRes);
    expect(promptJson.result.messages[0].content.text).toContain('panic_mint_chaos_token');
  });

  it('executes panic_mint_chaos_token and enforces jitter/cap rules with actionable recovery errors', async () => {
    const { POST } = await import('../src/app/api/mcp/route');

    // 1. Valid mint
    const mintRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'panic_mint_chaos_token',
          arguments: {
            targetHost: 'httpbin.org',
            fault: '502',
            customTtl: 0.5
          }
        }
      })
    );
    expect(mintRes.status).toBe(200);
    const mintJson = await parseMcpRpcResponse(mintRes);
    expect(mintJson.result.isError).toBeFalsy();
    expect(mintJson.result.structuredContent.tokenId).toBe('tok_mcp_123');
    expect(mintJson.result.structuredContent.jwtToken).toBeDefined();
    expect(mockChaosLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'AGENT_API',
          injectedFault: 'TOKEN_MINTED',
          edgeColo: 'NRT'
        })
      })
    );

    // 2. Reject jitter > latency for latency fault
    const badJitterRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'panic_mint_chaos_token',
          arguments: {
            targetHost: 'httpbin.org',
            fault: 'latency',
            latency: 100,
            jitter: 500
          }
        }
      })
    );
    const badJitterJson = await parseMcpRpcResponse(badJitterRes);
    expect(badJitterJson.result.isError).toBe(true);
    expect(badJitterJson.result.content[0].text).toContain('INVALID_PARAMETERS');

    // 3. Concurrent cap exceeded actionable error
    mockTokenFindMany.mockResolvedValueOnce(
      Array.from({ length: 5 }, (_, i) => ({
        id: `tok_full_${i}`,
        tokenHint: `hint_${i}`,
        createdAt: new Date(),
        config: JSON.stringify({ ttlHours: 1 })
      }))
    );
    const capRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'panic_mint_chaos_token',
          arguments: { targetHost: 'httpbin.org', fault: '504' }
        }
      })
    );
    const capJson = await parseMcpRpcResponse(capRes);
    expect(capJson.result.isError).toBe(true);
    expect(capJson.result.content[0].text).toContain('CONCURRENT_CAP_EXCEEDED');
    expect(capJson.result.content[0].text).toContain('panic_revoke_chaos_token');
  });

  it('executes list, revoke, revoke-all, quota status, and query_audit_logs tools', async () => {
    const { POST } = await import('../src/app/api/mcp/route');

    // 1. panic_get_quota_status
    const quotaRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: { name: 'panic_get_quota_status', arguments: {} }
      })
    );
    const quotaJson = await parseMcpRpcResponse(quotaRes);
    expect(quotaJson.result.structuredContent.dailyUsage).toBe(4);
    expect(quotaJson.result.structuredContent.hourlyUsage).toBe(2);

    // 2. panic_revoke_chaos_token (success)
    mockTokenFindFirst.mockResolvedValueOnce({
      id: 'tok_mcp_123',
      userId: 'user_mcp_1',
      targetHost: 'httpbin.org',
      tokenHint: 'eyJhbGci...abcd',
      isRevoked: false
    });
    const revRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'panic_revoke_chaos_token', arguments: { tokenId: 'tok_mcp_123' } }
      })
    );
    const revJson = await parseMcpRpcResponse(revRes);
    expect(revJson.result.structuredContent.success).toBe(true);
    expect(mockTokenUpdate).toHaveBeenCalledWith({
      where: { id: 'tok_mcp_123' },
      data: { isRevoked: true }
    });

    // 3. panic_revoke_all_chaos_tokens requires confirm=true
    const badRevAllRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: { name: 'panic_revoke_all_chaos_tokens', arguments: { confirm: false } }
      })
    );
    const badRevAllJson = await parseMcpRpcResponse(badRevAllRes);
    expect(badRevAllJson.result.isError).toBe(true);
    expect(mockTransaction).not.toHaveBeenCalled();

    const revAllRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 23,
        method: 'tools/call',
        params: { name: 'panic_revoke_all_chaos_tokens', arguments: { confirm: true } }
      })
    );
    const revAllJson = await parseMcpRpcResponse(revAllRes);
    expect(revAllJson.result.structuredContent.success).toBe(true);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockChaosLogCreate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'AGENT_API',
          targetUrl: 'ALL_ACTIVE_TOKENS',
          injectedFault: 'TOKEN_REVOKED'
        })
      })
    );

    // 4. panic_query_audit_logs
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_1',
          source: 'DIRECT_DATA_PLANE',
          targetUrl: 'https://httpbin.org/get',
          injectedFault: '502',
          tokenId: 'tok_mcp_123',
          tokenHint: 'eyJhbGci...abcd',
          edgeColo: 'NRT',
          statusCode: 502,
          latencyMs: 0,
          rayId: 'ray_1-NRT',
          executedAt: new Date('2026-12-01T12:00:00Z')
        }
      ])
      .mockResolvedValueOnce([
        { injectedFault: '502', targetUrl: 'https://httpbin.org/get', tokenId: 'tok_mcp_123', latencyMs: 0 }
      ]);
    mockChaosLogCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    const logsRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 24,
        method: 'tools/call',
        params: {
          name: 'panic_query_audit_logs',
          arguments: { source: 'DIRECT_DATA_PLANE', page: 1, limit: 10 }
        }
      })
    );
    const logsJson = await parseMcpRpcResponse(logsRes);
    expect(logsJson.result.structuredContent.logs.length).toBe(1);
    expect(logsJson.result.structuredContent.logs[0].edgeColo).toBe('NRT');
    expect(logsJson.result.structuredContent.summary.totalInjections).toBe(1);
  });

  it('shares mint, audit-logs, and revoke-all rate limits across MCP and REST routes (PD-MCP-01)', async () => {
    const { POST: mcpPost } = await import('../src/app/api/mcp/route');
    const { POST: restMintPost } = await import('../src/app/api/v1/chaos/tokens/route');
    const { GET: restAuditGet } = await import('../src/app/api/audit/logs/route');
    const { POST: restRevokeAllPost } = await import('../src/app/api/user/revoke-all/route');

    // 1. Burn 15 mint calls via MCP (even failing pre-cap calls should consume rate limit before DoH/D1)
    mockTokenFindMany.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({
        id: `tok_cap_${i}`,
        targetHost: 'httpbin.org',
        isRevoked: false,
        tokenHint: `hint_${i}`,
        createdAt: new Date(),
        config: JSON.stringify({ ttlHours: 1 })
      }))
    );

    for (let i = 0; i < 15; i++) {
      const res = await mcpPost(
        buildMcpPostRequest({
          jsonrpc: '2.0',
          id: 100 + i,
          method: 'tools/call',
          params: {
            name: 'panic_mint_chaos_token',
            arguments: { targetHost: 'httpbin.org', fault: '502' }
          }
        })
      );
      expect(res.status).toBe(200);
    }
    expect(mockResolveHostIps).toHaveBeenCalledTimes(15);

    // 16th call via MCP is rate-limited BEFORE DoH lookup
    const mcpRateLimited = await mcpPost(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 116,
        method: 'tools/call',
        params: {
          name: 'panic_mint_chaos_token',
          arguments: { targetHost: 'httpbin.org', fault: '502' }
        }
      })
    );
    const mcpRateJson = await parseMcpRpcResponse(mcpRateLimited);
    expect(mcpRateJson.result.isError).toBe(true);
    expect(mcpRateJson.result.content[0].text).toContain('RATE_LIMIT_EXCEEDED');
    expect(mockResolveHostIps).toHaveBeenCalledTimes(15);

    // 17th attempt via REST v1/chaos/tokens shares the same mint:userId bucket -> HTTP 429
    const restMintLimited = await restMintPost(
      new Request('https://panic.andrewwangdev.com/api/v1/chaos/tokens', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer pd_live_mcp_test_key_1234567890'
        },
        body: JSON.stringify({ targetHost: 'httpbin.org', fault: '502' })
      })
    );
    expect(restMintLimited.status).toBe(429);
    expect(Number(restMintLimited.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    // 2. Burn 30 audit-log queries via MCP, verify 31st REST GET /api/audit/logs returns HTTP 429
    for (let i = 0; i < 30; i++) {
      const res = await mcpPost(
        buildMcpPostRequest({
          jsonrpc: '2.0',
          id: 200 + i,
          method: 'tools/call',
          params: { name: 'panic_query_audit_logs', arguments: { page: 1, limit: 10 } }
        })
      );
      expect(res.status).toBe(200);
    }

    const restAuditLimited = await restAuditGet(
      new Request('https://panic.andrewwangdev.com/api/audit/logs?limit=10', {
        headers: { authorization: 'Bearer pd_live_mcp_test_key_1234567890' }
      })
    );
    expect(restAuditLimited.status).toBe(429);
    expect(Number(restAuditLimited.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    // 3. Burn 10 revoke-all calls via REST, verify 11th MCP panic_revoke_all_chaos_tokens is blocked
    for (let i = 0; i < 10; i++) {
      const res = await restRevokeAllPost(
        new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
          method: 'POST',
          headers: { authorization: 'Bearer pd_live_mcp_test_key_1234567890' }
        })
      );
      expect(res.status).toBe(200);
    }

    const mcpRevokeLimited = await mcpPost(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 300,
        method: 'tools/call',
        params: { name: 'panic_revoke_all_chaos_tokens', arguments: { confirm: true } }
      })
    );
    const mcpRevokeJson = await parseMcpRpcResponse(mcpRevokeLimited);
    expect(mcpRevokeJson.result.isError).toBe(true);
    expect(mcpRevokeJson.result.content[0].text).toContain('RATE_LIMIT_EXCEEDED');
  });

  it('preserves older active tokens when >50 newer revoked tokens exist and reports real-time post-mint counts (PD-MCP-02, PD-MCP-03)', async () => {
    const { POST: mcpPost } = await import('../src/app/api/mcp/route');
    const now = Date.now();

    const olderActive = [
      {
        id: 'tok_old_active_1',
        targetHost: 'alpha.example.com',
        tokenHint: 'hint_old_1',
        isRevoked: false,
        config: JSON.stringify({ fault: '502', ttlHours: 24 }),
        createdAt: new Date(now - 3600_000)
      },
      {
        id: 'tok_old_active_2',
        targetHost: 'beta.example.com',
        tokenHint: 'hint_old_2',
        isRevoked: false,
        config: JSON.stringify({ fault: '504', ttlHours: 24 }),
        createdAt: new Date(now - 3500_000)
      }
    ];

    const newerRevoked = Array.from({ length: 55 }, (_, i) => ({
      id: `tok_rev_${i}`,
      targetHost: 'revoked.example.com',
      tokenHint: `hint_rev_${i}`,
      isRevoked: true,
      config: JSON.stringify({ fault: '500', ttlHours: 1 }),
      createdAt: new Date(now - i * 1000)
    }));

    // countActiveTokens calls findMany(isRevoked=false), then listChaosTokensForUser calls findMany(take: 50)
    mockTokenFindMany
      .mockResolvedValueOnce(olderActive)
      .mockResolvedValueOnce(newerRevoked.slice(0, 50));

    const listRes = await mcpPost(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 400,
        method: 'tools/call',
        params: { name: 'panic_list_chaos_tokens', arguments: {} }
      })
    );
    const listJson = await parseMcpRpcResponse(listRes);
    const listedIds = listJson.result.structuredContent.tokens.map((t: any) => t.id);
    expect(listedIds).toContain('tok_old_active_1');
    expect(listedIds).toContain('tok_old_active_2');
    expect(listJson.result.structuredContent.activeTokensCount).toBe(2);

    // panic://tokens/active resource also preserves both older active tokens
    mockTokenFindMany
      .mockResolvedValueOnce(olderActive)
      .mockResolvedValueOnce(newerRevoked.slice(0, 50));
    const snapRes = await mcpPost(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 401,
        method: 'resources/read',
        params: { uri: 'panic://tokens/active' }
      })
    );
    const snapJson = await parseMcpRpcResponse(snapRes);
    const snapData = JSON.parse(snapJson.result.contents[0].text);
    expect(snapData.activeTokensCount).toBe(2);
    expect(snapData.activeTokens.map((t: any) => t.id)).toEqual(['tok_old_active_2', 'tok_old_active_1']);

    // PD-MCP-03: minting when 2 active tokens exist returns activeTokensCount=3 and remainingSlots=2
    mockTokenFindMany
      .mockResolvedValueOnce(olderActive) // pre-check (2)
      .mockResolvedValueOnce([
        ...olderActive,
        {
          id: 'tok_mcp_123',
          targetHost: 'httpbin.org',
          isRevoked: false,
          tokenHint: 'eyJhbGci...abcd',
          createdAt: new Date(),
          config: JSON.stringify({ ttlHours: 1 })
        }
      ]); // post-check (3)

    const mintRes = await mcpPost(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 402,
        method: 'tools/call',
        params: {
          name: 'panic_mint_chaos_token',
          arguments: { targetHost: 'httpbin.org', fault: '502' }
        }
      })
    );
    const mintJson = await parseMcpRpcResponse(mintRes);
    expect(mintJson.result.structuredContent.activeTokensCount).toBe(3);
    expect(mintJson.result.structuredContent.remainingSlots).toBe(2);
  });

  it('guides agents to filter audit logs by target/fault and correlate tokenId, rayId, and executedAt instead of source=DIRECT_DATA_PLANE', async () => {
    const { POST } = await import('../src/app/api/mcp/route');

    const toolsRes = await POST(buildMcpPostRequest({ jsonrpc: '2.0', id: 500, method: 'tools/list' }));
    const toolsJson = await parseMcpRpcResponse(toolsRes);
    const queryTool = toolsJson.result.tools.find((t: { name: string }) => t.name === 'panic_query_audit_logs');
    expect(queryTool.description).not.toContain('filter with source="DIRECT_DATA_PLANE"');
    expect(queryTool.description).toContain('target');
    expect(queryTool.description).toContain('fault');
    expect(queryTool.description).toContain('tokenId');
    expect(queryTool.description).toContain('rayId');
    expect(queryTool.description).toContain('executedAt');

    const promptRes = await POST(
      buildMcpPostRequest({
        jsonrpc: '2.0',
        id: 501,
        method: 'prompts/get',
        params: {
          name: 'chaos_resilience_experiment',
          arguments: { targetHost: 'api.example.com', faultScenario: '502 Bad Gateway' }
        }
      })
    );
    const promptJson = await parseMcpRpcResponse(promptRes);
    const promptText = promptJson.result.messages[0].content.text as string;
    expect(promptText).not.toContain('source="DIRECT_DATA_PLANE"');
    expect(promptText).toContain('target="api.example.com"');
    expect(promptText).toContain('fault');
    expect(promptText).toContain('tokenId');
    expect(promptText).toContain('rayId');
    expect(promptText).toContain('executedAt');
  });
});
