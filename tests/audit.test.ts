import { describe, it, expect, vi, beforeEach } from 'vitest';
import { _clearRateLimitStore } from '../src/lib/rateLimit';

const mockAuth = vi.fn();
const mockAuthenticateApiKey = vi.fn();
const mockChaosLogFindMany = vi.fn();
const mockChaosLogCount = vi.fn();
const mockTokenFindMany = vi.fn();
const mockUserFindFirst = vi.fn();

vi.mock('@/auth', () => ({
  auth: () => mockAuth()
}));

vi.mock('@/lib/apiKey', () => ({
  authenticateApiKey: (auth: string | null) => mockAuthenticateApiKey(auth)
}));

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    chaosLog: {
      findMany: mockChaosLogFindMany,
      count: mockChaosLogCount
    },
    token: {
      findMany: mockTokenFindMany
    },
    user: {
      findFirst: mockUserFindFirst
    }
  })
}));

describe('Audit Logs API (GET /api/audit/logs)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _clearRateLimitStore();
    mockUserFindFirst.mockResolvedValue({ id: 'user_session_1', githubId: 'gh_1' });
  });

  it('rejects unauthenticated requests with 401', async () => {
    mockAuth.mockResolvedValueOnce(null);
    mockAuthenticateApiKey.mockResolvedValueOnce(null);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('rejects deleted user session (githubId: null) with 401', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'deleted_user' } });
    mockUserFindFirst.mockResolvedValueOnce(null); // No active user with githubId not null

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns structured logs and summary stats when authenticated via Session', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_1',
          source: 'AGENT_API',
          targetUrl: 'https://api.example.com',
          injectedFault: '502',
          tokenId: 'tok_1',
          tokenHint: 'tok_1...',
          edgeColo: 'LAX',
          statusCode: 502,
          latencyMs: 0,
          rayId: 'ray_123',
          executedAt: new Date('2026-11-16T12:00:00Z')
        }
      ])
      .mockResolvedValueOnce([
        { injectedFault: '502', targetUrl: 'https://api.example.com' },
        { injectedFault: '502', targetUrl: 'https://api.example.com' }
      ]);
    mockChaosLogCount
      .mockResolvedValueOnce(42) // filteredCount
      .mockResolvedValueOnce(38) // totalInjectionsCount (excludes non-injection events)
      .mockResolvedValueOnce(5)  // todayInjectionsCount (excludes non-injection events)
      .mockResolvedValueOnce(42); // totalAuditEventsCount
    mockTokenFindMany.mockResolvedValueOnce([
      { id: 'tok_1', config: JSON.stringify({ fault: '502' }) }
    ]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?limit=10');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.logs.length).toBe(1);
    expect(json.logs[0].edgeColo).toBe('LAX');
    expect(json.logs[0].faultPolicy).toBeDefined();
    expect(json.logs[0].faultPolicy.fault).toBe('502');
    expect(json.summary.totalInjections).toBe(38);
    expect(json.summary.todayInjections).toBe(5);
    expect(json.summary.totalAuditEvents).toBe(42);
    expect(json.summary.sampledRecords).toBe(2);
    expect(json.summary.isSampled).toBe(false);
    expect(json.summary.topTargets[0]).toEqual({ target: 'api.example.com', count: 2 });
    // Verify totalInjections and todayInjections explicitly exclude non-injection log outcomes
    expect(mockChaosLogCount).toHaveBeenNthCalledWith(2, {
      where: {
        userId: 'user_session_1',
        injectedFault: {
          notIn: expect.arrayContaining([
            'TOKEN_MINTED',
            'TOKEN_REVOKED',
            'PASSTHROUGH',
            'PASSTHROUGH_UPSTREAM_ERROR',
            'UPSTREAM_ERROR',
            'NO_FAULT_TRIGGERED'
          ])
        }
      }
    });
    expect(mockChaosLogCount).toHaveBeenNthCalledWith(3, {
      where: expect.objectContaining({
        userId: 'user_session_1',
        injectedFault: {
          notIn: expect.arrayContaining([
            'TOKEN_MINTED',
            'TOKEN_REVOKED',
            'PASSTHROUGH',
            'PASSTHROUGH_UPSTREAM_ERROR',
            'UPSTREAM_ERROR',
            'NO_FAULT_TRIGGERED'
          ])
        }
      })
    });
    expect(mockChaosLogCount).toHaveBeenNthCalledWith(4, {
      where: { userId: 'user_session_1' }
    });
  });

  it('allows access via API Key when no session is present', async () => {
    mockAuth.mockResolvedValueOnce(null);
    mockAuthenticateApiKey.mockResolvedValueOnce({ id: 'user_apikey_2' });
    mockChaosLogFindMany.mockResolvedValue([]);
    mockChaosLogCount.mockResolvedValue(0);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs', {
      headers: { 'authorization': 'Bearer pd_live_key' }
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
  });

  it('preserves historical latency fixture without inflating faultCounts from Token.config', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_combo',
          source: 'EDGE_INGRESS',
          targetUrl: 'https://api.example.com',
          injectedFault: 'latency',
          tokenId: 'tok_combo',
          tokenHint: 'tok_combo...',
          edgeColo: 'SJC',
          statusCode: 200,
          latencyMs: 1200,
          rayId: 'ray_combo',
          executedAt: new Date()
        }
      ])
      .mockResolvedValueOnce([
        {
          injectedFault: 'latency',
          targetUrl: 'https://api.example.com',
          tokenId: 'tok_combo',
          latencyMs: 1200
        }
      ]);
    mockChaosLogCount.mockResolvedValue(1);
    mockTokenFindMany.mockResolvedValueOnce([
      {
        id: 'tok_combo',
        config: JSON.stringify({
          fault: 'latency',
          latency: 1200,
          jitter: 300,
          packetLoss: 30,
          distribution: 'Normal',
          mutilationStrategy: 'Unexpected EOF'
        })
      }
    ]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary.faultCounts).toEqual({
      latency: 1
    });
  });

  it('maintains stable summary metrics across pagination without drift on historical fixture', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    // Simulate page 2 where visible logs have NO tokenId (or different tokenId)
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_page2',
          source: 'DIRECT_DATA_PLANE',
          targetUrl: 'https://other.example.com',
          injectedFault: 'PASSTHROUGH',
          tokenId: null,
          tokenHint: null,
          edgeColo: 'FRA',
          statusCode: 200,
          latencyMs: 10,
          rayId: 'ray_p2',
          executedAt: new Date()
        }
      ])
      // allUserLogs still has tok_combo from earlier
      .mockResolvedValueOnce([
        {
          injectedFault: 'latency',
          targetUrl: 'https://api.example.com',
          tokenId: 'tok_combo',
          latencyMs: 1200
        }
      ]);
    mockChaosLogCount.mockResolvedValue(100);
    mockTokenFindMany.mockResolvedValueOnce([
      {
        id: 'tok_combo',
        config: JSON.stringify({
          fault: 'latency',
          latency: 1200,
          jitter: 250,
          packetLoss: 10,
          distribution: 'Pareto',
          mutilationStrategy: 'Garbage Injection'
        })
      }
    ]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?page=2&limit=25');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.pagination).toEqual({
      page: 2,
      limit: 25,
      total: 100,
      totalPages: 4
    });
    expect(mockChaosLogFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 25,
      skip: 25
    }));
    // Summary counts remain stable across pagination and reflect actual executed outcome only
    expect(json.summary.faultCounts).toEqual({
      latency: 1
    });
    // Row without Token.config falls back to global default 'Uniform'
    expect(json.logs[0].faultPolicy.distribution).toBe('Uniform');
  });

  it('aggregates compound executed fault dimensions accurately and excludes lifecycle, passthrough, no-fault, and upstream errors', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_combo',
          source: 'WEB_DASHBOARD',
          targetUrl: 'https://api.example.com',
          injectedFault: 'MUTATION:Unexpected EOF',
          tokenId: 'tok_combo',
          tokenHint: 'tok_combo...',
          edgeColo: 'SJC',
          statusCode: 200,
          latencyMs: 1200,
          rayId: 'ray_combo',
          executedAt: new Date()
        }
      ])
      .mockResolvedValueOnce([
        // Lifecycle & non-fault / natural upstream errors: MUST NOT increment faultCounts
        { injectedFault: 'TOKEN_MINTED', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'TOKEN_REVOKED', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'PASSTHROUGH', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'PASSTHROUGH_UPSTREAM_ERROR', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'UPSTREAM_ERROR', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 500 },
        { injectedFault: 'NO_FAULT_TRIGGERED', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        // Actual executed outcomes:
        { injectedFault: 'MUTATION:Unexpected EOF', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 1200 },
        { injectedFault: 'MUTATION:Type Poisoning', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'DROP_444', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 0 },
        { injectedFault: 'latency', targetUrl: 'https://api.example.com', tokenId: 'tok_combo', latencyMs: 400 },
        { injectedFault: '502', targetUrl: 'https://api.example.com', tokenId: 'tok_502', latencyMs: 0 }
      ]);
    mockChaosLogCount.mockResolvedValue(11);
    mockTokenFindMany.mockResolvedValueOnce([
      {
        id: 'tok_combo',
        config: JSON.stringify({
          fault: 'latency',
          latency: 1200,
          jitter: 300,
          packetLoss: 30,
          mutilationStrategy: 'Unexpected EOF'
        })
      }
    ]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary.faultCounts).toEqual({
      'Unexpected EOF': 1,
      'Type Poisoning': 1,
      latency: 2,
      drop: 1,
      '502': 1
    });
    // Missing distribution in Token.config falls back to global default 'Uniform'
    expect(json.logs[0].faultPolicy.distribution).toBe('Uniform');
    expect(json.logs[0].faultPolicy.fault).toBe('MUTATION:Unexpected EOF');
  });

  it('expands ?fault=latency to cover the complete latency policy family including NO_FAULT_TRIGGERED and UPSTREAM_ERROR', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mockChaosLogCount.mockResolvedValue(0);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?fault=latency');
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(mockChaosLogFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        injectedFault: {
          in: [
            'latency',
            'DROP_444',
            'MUTATION:Empty Shell',
            'MUTATION:Unexpected EOF',
            'MUTATION:Type Poisoning',
            'NO_FAULT_TRIGGERED',
            'UPSTREAM_ERROR'
          ]
        }
      })
    }));
  });

  it('handles invalid/non-numeric page and limit parameters gracefully without NaN', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany.mockResolvedValueOnce([]);
    mockChaosLogCount.mockResolvedValue(50);
    mockTokenFindMany.mockResolvedValueOnce([]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?page=invalid&limit=xyz');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 25,
      total: 50,
      totalPages: 2
    });
    expect(mockChaosLogFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 25,
      skip: 0
    }));
  });

  it('clamps negative page and out-of-range limit safely', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany.mockResolvedValueOnce([]);
    mockChaosLogCount.mockResolvedValue(50);
    mockTokenFindMany.mockResolvedValueOnce([]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?page=-5&limit=999');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 100,
      total: 50,
      totalPages: 1
    });
    expect(mockChaosLogFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100,
      skip: 0
    }));
  });

  it('correctly computes filtered pagination totals when filter parameters are applied', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([
        {
          id: 'log_filt_1',
          source: 'EDGE_INGRESS',
          targetUrl: 'https://filtered.com',
          injectedFault: '502',
          tokenId: 'tok_f1',
          executedAt: new Date('2026-11-20T10:00:00Z')
        }
      ])
      .mockResolvedValueOnce([]); // allUserLogs
    mockChaosLogCount
      .mockResolvedValueOnce(3)    // filteredCount (only 3 match ?fault=502)
      .mockResolvedValueOnce(1200) // totalInjectionsCount
      .mockResolvedValueOnce(2)    // todayInjectionsCount
      .mockResolvedValueOnce(1500); // totalAuditEventsCount
    mockTokenFindMany.mockResolvedValueOnce([]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs?fault=502&page=1&limit=2');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2
    });
    expect(json.summary.totalInjections).toBe(1200);
    expect(json.summary.totalAuditEvents).toBe(1500);
    expect(json.summary.isSampled).toBe(true);
    expect(mockChaosLogCount).toHaveBeenCalledWith({
      where: expect.objectContaining({ userId: 'user_session_1', injectedFault: '502' })
    });
  });

  it('batches token config queries in chunks of 50 without scanning all user tokens', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    // Generate 150 distinct token candidates across visible logs and allUserLogs
    const mockLogs = Array.from({ length: 50 }, (_, i) => ({
      id: `log_${i}`,
      source: 'AGENT_API',
      targetUrl: 'https://example.com',
      injectedFault: 'latency',
      tokenId: `tok_${i}`,
      executedAt: new Date('2026-11-20T10:00:00Z')
    }));
    const mockAllLogs = Array.from({ length: 150 }, (_, i) => ({
      injectedFault: 'latency',
      targetUrl: 'https://example.com',
      tokenId: `tok_${i}`,
      latencyMs: 10
    }));

    mockChaosLogFindMany
      .mockResolvedValueOnce(mockLogs)
      .mockResolvedValueOnce(mockAllLogs);
    mockChaosLogCount.mockResolvedValue(150);

    // Mock findMany for 3 chunks of 50 (safely below D1's 98-parameter bind limit)
    mockTokenFindMany
      .mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ id: `tok_${i}`, config: JSON.stringify({ fault: 'latency' }) })))
      .mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ id: `tok_${50 + i}`, config: JSON.stringify({ fault: 'latency' }) })))
      .mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ id: `tok_${100 + i}`, config: JSON.stringify({ fault: 'latency' }) })));

    const { GET } = await import('../src/app/api/audit/logs/route');
    const req = new Request('https://panic.andrewwangdev.com/api/audit/logs');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);

    // Verify token.findMany was called with chunked { id: { in: chunk } }, NEVER with bare { userId }
    expect(mockTokenFindMany).toHaveBeenCalledTimes(3);
    for (let callIdx = 1; callIdx <= 3; callIdx++) {
      expect(mockTokenFindMany).toHaveBeenNthCalledWith(callIdx, {
        where: { id: { in: expect.any(Array) } },
        select: { id: true, config: true }
      });
    }
  });

  it('normalizes bare host and host:port targetUrl values into consistent target breakdown hostnames', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { injectedFault: '502', targetUrl: 'https://api.example.com:8443/v1/orders', tokenId: null, latencyMs: 0 },
        { injectedFault: 'TOKEN_MINTED', targetUrl: 'api.example.com:8443', tokenId: null, latencyMs: null },
        { injectedFault: '504', targetUrl: 'httpbin.org', tokenId: null, latencyMs: 0 }
      ]);
    mockChaosLogCount.mockResolvedValueOnce(0).mockResolvedValueOnce(2).mockResolvedValueOnce(2).mockResolvedValueOnce(3);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const res = await GET(new Request('https://panic.andrewwangdev.com/api/audit/logs'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary.topTargets).toEqual([
      { target: 'api.example.com', count: 2 },
      { target: 'httpbin.org', count: 1 }
    ]);
  });

  it('normalizes bracketed, protocol-prefixed, and bare IPv6 targetUrl values consistently', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    mockChaosLogFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { injectedFault: '502', targetUrl: 'https://[2606:4700:4700::1111]/v1/ping', tokenId: null, latencyMs: 0 },
        { injectedFault: 'TOKEN_MINTED', targetUrl: 'https://2606:4700:4700::1111', tokenId: null, latencyMs: null },
        { injectedFault: 'TOKEN_MINTED', targetUrl: '[2606:4700:4700::1111]:8443', tokenId: null, latencyMs: null },
        { injectedFault: 'TOKEN_MINTED', targetUrl: '2606:4700:4700::1111', tokenId: null, latencyMs: null }
      ]);
    mockChaosLogCount.mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(4);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const res = await GET(new Request('https://panic.andrewwangdev.com/api/audit/logs'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.summary.topTargets).toEqual([
      { target: '2606:4700:4700::1111', count: 4 }
    ]);
  });

  it('chunks token config lookup batches to at most 50 IDs to stay below D1 bind parameter limits', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'user_session_1' } });
    const manyLogs = Array.from({ length: 120 }, (_, i) => ({
      injectedFault: '502',
      targetUrl: 'https://api.example.com',
      tokenId: `tok_${i + 1}`,
      latencyMs: 0
    }));
    mockChaosLogFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(manyLogs);
    mockChaosLogCount.mockResolvedValueOnce(0).mockResolvedValueOnce(120).mockResolvedValueOnce(120).mockResolvedValueOnce(120);
    mockTokenFindMany.mockResolvedValue([]);

    const { GET } = await import('../src/app/api/audit/logs/route');
    const res = await GET(new Request('https://panic.andrewwangdev.com/api/audit/logs'));
    expect(res.status).toBe(200);
    expect(mockTokenFindMany).toHaveBeenCalledTimes(3);
    const chunkSizes = mockTokenFindMany.mock.calls.map(
      (call) => (call[0] as { where: { id: { in: string[] } } }).where.id.in.length
    );
    expect(chunkSizes).toEqual([50, 50, 20]);
  });
});
