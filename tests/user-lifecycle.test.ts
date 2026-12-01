import { describe, it, expect, vi, beforeEach } from 'vitest';
import { _clearRateLimitStore } from '../src/lib/rateLimit';

const mockAuth = vi.fn();
const mockAuthenticateApiKey = vi.fn();
const mockUserFindFirst = vi.fn();
const mockUserUpdate = vi.fn();
const mockTokenFindMany = vi.fn();
const mockTokenUpdateMany = vi.fn();
const mockChaosLogCreate = vi.fn();
const mockTransaction = vi.fn();

vi.mock('@/auth', () => ({
  auth: () => mockAuth()
}));

vi.mock('@/lib/apiKey', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/apiKey')>('../src/lib/apiKey');
  return {
    ...actual,
    authenticateApiKey: (auth: string | null) => mockAuthenticateApiKey(auth)
  };
});

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    user: {
      findFirst: mockUserFindFirst,
      update: mockUserUpdate
    },
    token: {
      findMany: mockTokenFindMany,
      updateMany: mockTokenUpdateMany
    },
    chaosLog: {
      create: mockChaosLogCreate
    },
    $transaction: mockTransaction
  })
}));

describe('User Lifecycle APIs: revoke-all and delete', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    _clearRateLimitStore();
    mockAuth.mockResolvedValue(null);
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockTransaction.mockImplementation((promises: any[]) => Promise.all(promises));
    mockUserFindFirst.mockResolvedValue({ id: 'user_test_1', githubId: 'gh_123', dailyQuota: 3, hourlyQuota: 1, lastQuotaReset: new Date() });
    mockUserUpdate.mockResolvedValue({ id: 'user_test_1' });
    mockTokenFindMany.mockResolvedValue([]);
    mockTokenUpdateMany.mockResolvedValue({ count: 3 });
    mockChaosLogCreate.mockResolvedValue({ id: 'log_rev_1' });
  });

  describe('POST /api/user/revoke-all', () => {
    it('rejects unauthenticated requests with 401', async () => {
      mockAuth.mockResolvedValueOnce(null);
      const { POST } = await import('../src/app/api/user/revoke-all/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', { method: 'POST' });
      const res = await POST(req);
      expect(res.status).toBe(401);
    });

    it('atomically executes user.update and token.updateMany inside $transaction', async () => {
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const { POST } = await import('../src/app/api/user/revoke-all/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
        method: 'POST',
        headers: { 'cf-ray': 'ray_123-LAX' }
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);

      // Verify that $transaction was called
      expect(mockTransaction).toHaveBeenCalledTimes(1);
      const transactionArgs = mockTransaction.mock.calls[0][0];
      expect(Array.isArray(transactionArgs)).toBe(true);
      expect(transactionArgs.length).toBe(2);

      // Verify audit log creation
      expect(mockChaosLogCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user_test_1',
          injectedFault: 'TOKEN_REVOKED',
          source: 'WEB_DASHBOARD'
        })
      }));
    });

    it('enforces 10 req/min per-user rate limit with Retry-After on revoke-all (PD-MCP-01)', async () => {
      const { POST } = await import('../src/app/api/user/revoke-all/route');
      for (let i = 0; i < 10; i++) {
        mockAuth.mockResolvedValueOnce({ user: { id: 'user_rl_revoke' } });
        mockUserFindFirst.mockResolvedValueOnce({ id: 'user_rl_revoke', githubId: 'gh_rl' });
        const res = await POST(new Request('https://panic.andrewwangdev.com/api/user/revoke-all', { method: 'POST' }));
        expect(res.status).toBe(200);
      }

      mockAuth.mockResolvedValueOnce({ user: { id: 'user_rl_revoke' } });
      mockUserFindFirst.mockResolvedValueOnce({ id: 'user_rl_revoke', githubId: 'gh_rl' });
      const blocked = await POST(new Request('https://panic.andrewwangdev.com/api/user/revoke-all', { method: 'POST' }));
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    });
  });

  describe('POST /api/user/delete', () => {
    it('rejects unauthenticated requests with 401', async () => {
      mockAuth.mockResolvedValueOnce(null);
      const { POST } = await import('../src/app/api/user/delete/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/delete', { method: 'POST' });
      const res = await POST(req);
      expect(res.status).toBe(401);
    });

    it('atomically scrambles user profile and revokes tokens inside $transaction', async () => {
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const { POST } = await import('../src/app/api/user/delete/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/delete', { method: 'POST' });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);

      // Verify $transaction was called
      expect(mockTransaction).toHaveBeenCalledTimes(1);
      const transactionArgs = mockTransaction.mock.calls[0][0];
      expect(Array.isArray(transactionArgs)).toBe(true);
      expect(transactionArgs.length).toBe(2);
    });

    it('blocks cross-origin malicious mutation requests with 403 (PD-AUDIT-03)', async () => {
      const { POST: revokePost } = await import('../src/app/api/user/revoke-all/route');
      const maliciousReq = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
        method: 'POST',
        headers: {
          origin: 'https://attacker.andrewwangdev.com',
          host: 'panic.andrewwangdev.com'
        }
      });
      const res = await revokePost(maliciousReq);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Forbidden: Cross-Origin Request Blocked' });

      // Verify same origin is permitted
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const legitimateReq = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
        method: 'POST',
        headers: {
          origin: 'https://panic.andrewwangdev.com',
          host: 'panic.andrewwangdev.com'
        }
      });
      const resOk = await revokePost(legitimateReq);
      expect(resOk.status).toBe(200);
    });

    it('allows M2M Bearer API Key requests without Origin even in production and records source=AGENT_API', async () => {
      mockAuth.mockResolvedValueOnce(null);
      mockAuthenticateApiKey.mockResolvedValueOnce({ id: 'user_m2m_1', username: 'bot', email: null });

      const prevEnv = process.env.NODE_ENV;
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      try {
        const { POST } = await import('../src/app/api/user/revoke-all/route');
        const req = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
          method: 'POST',
          headers: {
            authorization: 'Bearer pd_live_valid_key_1234567890',
            'cf-ray': 'ray_999-SJC'
          }
        });
        const res = await POST(req);
        expect(res.status).toBe(200);
        expect(mockTransaction).toHaveBeenCalledTimes(1);
        expect(mockChaosLogCreate).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user_m2m_1',
            source: 'AGENT_API',
            injectedFault: 'TOKEN_REVOKED'
          })
        }));
      } finally {
        (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      }
    });

    it('rejects cross-origin browser requests carrying Bearer API Key with 403 and invalid Bearer Key with 401', async () => {
      const { POST } = await import('../src/app/api/user/revoke-all/route');

      const crossOriginReq = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
        method: 'POST',
        headers: {
          authorization: 'Bearer pd_live_valid_key_1234567890',
          origin: 'https://evil.example.com',
          host: 'panic.andrewwangdev.com'
        }
      });
      const res403 = await POST(crossOriginReq);
      expect(res403.status).toBe(403);

      mockAuthenticateApiKey.mockResolvedValueOnce(null);
      const invalidKeyReq = new Request('https://panic.andrewwangdev.com/api/user/revoke-all', {
        method: 'POST',
        headers: {
          authorization: 'Bearer pd_live_invalid_key'
        }
      });
      const res401 = await POST(invalidKeyReq);
      expect(res401.status).toBe(401);
    });
  });

  describe('GET /api/user/stats (Dual-Auth)', () => {
    it('returns quota stats when authenticated via Bearer API Key', async () => {
      mockAuth.mockResolvedValueOnce(null);
      mockAuthenticateApiKey.mockResolvedValueOnce({ id: 'user_m2m_1', username: 'bot', email: null });
      mockTokenFindMany.mockResolvedValueOnce([
        { id: 't1', tokenHint: 'h1', createdAt: new Date(), config: JSON.stringify({ ttlHours: 1 }) }
      ]);

      const { GET } = await import('../src/app/api/user/stats/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/stats', {
        headers: { authorization: 'Bearer pd_live_valid_key_1234567890' }
      });
      const res = await GET(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.tokens).toBe(1);
      expect(json.dailyUsage).toBe(3);
      expect(json.hourlyUsage).toBe(1);
      expect(json.dailyLimit).toBe(100);
      expect(json.hourlyLimit).toBe(30);
    });

    it('rejects unauthenticated requests to /api/user/stats with 401', async () => {
      mockAuth.mockResolvedValueOnce(null);
      mockAuthenticateApiKey.mockResolvedValueOnce(null);

      const { GET } = await import('../src/app/api/user/stats/route');
      const res = await GET(new Request('https://panic.andrewwangdev.com/api/user/stats'));
      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/user/api-key (PD-INFO-08)', () => {
    it('generates API key without cascading token revocation by default', async () => {
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const { POST: apiKeyPost } = await import('../src/app/api/user/api-key/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/api-key', {
        method: 'POST',
        headers: {
          origin: 'https://panic.andrewwangdev.com',
          host: 'panic.andrewwangdev.com',
          'content-type': 'application/json'
        },
        body: JSON.stringify({})
      });
      const res = await apiKeyPost(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.cascadeRevoked).toBe(false);
      expect(json.message).toContain('Active tokens remain valid');
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockUserUpdate).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'user_test_1' },
        data: expect.objectContaining({ apiKeyHash: expect.any(String) })
      }));
    });

    it('cascades token revocation and increments jwtSalt when cascadeRevokeTokens is true', async () => {
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const { POST: apiKeyPost } = await import('../src/app/api/user/api-key/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/api-key', {
        method: 'POST',
        headers: {
          origin: 'https://panic.andrewwangdev.com',
          host: 'panic.andrewwangdev.com',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ cascadeRevokeTokens: true })
      });
      const res = await apiKeyPost(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.cascadeRevoked).toBe(true);
      expect(json.message).toContain('all active tokens revoked');
      expect(mockTransaction).toHaveBeenCalledTimes(1);
    });
  });
});
