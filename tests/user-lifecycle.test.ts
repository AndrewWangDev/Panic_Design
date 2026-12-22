import { describe, it, expect, vi, beforeEach } from 'vitest';
import { _clearRateLimitStore } from '../src/lib/rateLimit';

const mockAuth = vi.fn();
const mockAuthenticateApiKey = vi.fn();
const mockUserFindFirst = vi.fn();
const mockUserFindUnique = vi.fn();
const mockUserUpdate = vi.fn();
const mockTokenFindMany = vi.fn();
const mockTokenUpdateMany = vi.fn();
const mockChaosLogCreate = vi.fn();
const mockTransaction = vi.fn();
let mockCloudflareD1: unknown = undefined;

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: mockCloudflareD1 ? { DB: mockCloudflareD1 } : {}
  })
}));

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
      findUnique: mockUserFindUnique,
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
    mockCloudflareD1 = undefined;
    mockAuth.mockResolvedValue(null);
    mockAuthenticateApiKey.mockResolvedValue(null);
    mockTransaction.mockImplementation((promises: any[]) => Promise.all(promises));
    mockUserFindFirst.mockResolvedValue({ id: 'user_test_1', githubId: 'gh_123', dailyQuota: 3, hourlyQuota: 1, lastQuotaReset: new Date() });
    mockUserFindUnique.mockResolvedValue({ id: 'user_test_1', githubId: 123, jwtSalt: 1, avatarUrl: null });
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

    it('enforces 10 req/min per-user rate limit with Retry-After on revoke-all', async () => {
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

    it('blocks cross-origin malicious mutation requests with 403', async () => {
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

      const batchMock = vi.fn(async (stmts: unknown[]) => [
        { success: true, meta: { changes: 1 } },
        { success: true, meta: { changes: stmts.length } }
      ]);
      mockCloudflareD1 = {
        prepare: (sql: string) => ({
          bind: (...args: unknown[]) => ({ sql, args, first: async () => null })
        }),
        batch: batchMock
      };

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
        expect(batchMock).toHaveBeenCalledTimes(1);
        expect(batchMock.mock.calls[0][0]).toHaveLength(2);
        expect(mockChaosLogCreate).toHaveBeenCalledWith(expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user_m2m_1',
            source: 'AGENT_API',
            injectedFault: 'TOKEN_REVOKED'
          })
        }));
      } finally {
        mockCloudflareD1 = undefined;
        (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      }
    });

    it('clears __Secure-, __Host-, and chunked Auth.js cookies with RFC 6265 attributes on account deletion', async () => {
      mockAuth.mockResolvedValueOnce({ user: { id: 'user_test_1' } });
      const { POST } = await import('../src/app/api/user/delete/route');
      const req = new Request('https://panic.andrewwangdev.com/api/user/delete', {
        method: 'POST',
        headers: {
          host: 'panic.andrewwangdev.com',
          origin: 'https://panic.andrewwangdev.com',
          cookie: '__Secure-authjs.session-token.0=chunk0; __Secure-authjs.session-token.1=chunk1; __Host-authjs.csrf-token=csrf123; unrelated=keep'
        }
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const setCookies = res.headers.getSetCookie();
      const findCookie = (name: string) => setCookies.find(c => c.startsWith(`${name}=`));

      for (const name of [
        '__Secure-authjs.session-token',
        '__Secure-authjs.session-token.0',
        '__Secure-authjs.session-token.1',
        '__Host-authjs.csrf-token',
        'authjs.session-token'
      ]) {
        const header = findCookie(name);
        expect(header, `missing Set-Cookie for ${name}`).toBeDefined();
        expect(header).toContain('Path=/');
        expect(header).toContain('Max-Age=0');
        expect(header).toContain('Secure');
        expect(header?.toLowerCase()).not.toContain('domain=');
      }
      expect(findCookie('unrelated')).toBeUndefined();
    });

    it('invalidates replayed session JWT in auth callback after account deletion (githubId IS NULL)', async () => {
      const { resolveActiveJwtToken } = await import('../src/lib/authCallbacks');

      // Active user succeeds and syncs jwtSalt
      mockUserFindFirst.mockResolvedValueOnce({
        id: 'user_active',
        jwtSalt: 3,
        avatarUrl: 'https://avatars.example/u.png',
        username: 'octocat'
      });
      const activeToken = await resolveActiveJwtToken({
        token: { internalId: 'user_active', jwtSalt: 1 }
      });
      expect(activeToken).not.toBeNull();
      expect(activeToken?.jwtSalt).toBe(3);

      // Deleted user (findFirst with githubId: { not: null } returns null) invalidates session
      mockUserFindFirst.mockResolvedValueOnce(null);
      const deletedToken = await resolveActiveJwtToken({
        token: { internalId: 'user_deleted', jwtSalt: 1 }
      });
      expect(deletedToken).toBeNull();
    });

    it('executes D1 atomic batch with real SQLite rollback guarantees and rejects already-deleted accounts', async () => {
      const sqliteMod = (process as unknown as {
        getBuiltinModule?: (id: string) => { DatabaseSync: new (path: string) => any } | undefined;
      }).getBuiltinModule?.('node:sqlite');
      if (!sqliteMod) return;

      const { deleteUserAccountAtomic, revokeAllUserTokensAtomic, rotateApiKeyAtomic } = await import('../src/lib/d1Atomic');
      const db = new sqliteMod.DatabaseSync(':memory:');
      try {
        db.exec(`
          CREATE TABLE "User" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "githubId" INTEGER,
            "username" TEXT,
            "email" TEXT,
            "avatarUrl" TEXT,
            "jwtSalt" INTEGER NOT NULL DEFAULT 0,
            "apiKeyHash" TEXT,
            "apiKeyPrefix" TEXT,
            "apiKeyCreatedAt" DATETIME,
            "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE "Token" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "userId" TEXT NOT NULL,
            "isRevoked" BOOLEAN NOT NULL DEFAULT false
          );
        `);
        db.prepare(
          'INSERT INTO "User" ("id", "githubId", "username", "email", "jwtSalt") VALUES (?, ?, ?, ?, ?)'
        ).run('u_batch', 555, 'alice', 'alice@example.com', 0);
        db.prepare('INSERT INTO "Token" ("id", "userId", "isRevoked") VALUES (?, ?, ?)').run('t_1', 'u_batch', 0);

        const makeD1 = () => ({
          prepare: (sql: string) => ({
            bind: (...args: unknown[]) => ({
              _sql: sql,
              _args: args,
              first: async <T = Record<string, unknown>>() =>
                (db.prepare(sql).get(...(args as Array<string | number | null>)) as T | undefined) ?? null,
              run: async () => {
                const res = db.prepare(sql).run(...(args as Array<string | number | null>));
                return { success: true, meta: { changes: Number(res.changes ?? 0) } };
              }
            })
          }),
          batch: async <T = { success: boolean; meta: { changes: number } }>(stmts: unknown[]) => {
            db.exec('BEGIN IMMEDIATE');
            try {
              const out: Array<{ success: boolean; meta: { changes: number } }> = [];
              for (const raw of stmts) {
                const s = raw as { _sql?: string; _args?: unknown[] };
                const res = db.prepare(s._sql!).run(...((s._args || []) as Array<string | number | null>));
                out.push({ success: true, meta: { changes: Number(res.changes ?? 0) } });
              }
              db.exec('COMMIT');
              return out as T[];
            } catch (err) {
              db.exec('ROLLBACK');
              throw err;
            }
          }
        });

        const d1 = makeD1();

        // 1. Cascade API key rotation atomically increments jwtSalt and revokes active tokens
        const rot = await rotateApiKeyAtomic({} as any, {
          userId: 'u_batch',
          apiKeyHash: 'hash_1',
          apiKeyPrefix: 'pd_live_abc...',
          apiKeyCreatedAt: new Date(),
          cascadeRevokeTokens: true
        }, d1);
        expect(rot.updated).toBe(true);
        expect((db.prepare('SELECT "jwtSalt", "apiKeyHash" FROM "User" WHERE "id" = ?').get('u_batch') as any)).toEqual({
          jwtSalt: 1,
          apiKeyHash: 'hash_1'
        });
        expect((db.prepare('SELECT "isRevoked" FROM "Token" WHERE "id" = ?').get('t_1') as any).isRevoked).toBe(1);

        // 2. Delete account atomically clears githubId, apiKeyHash, increments jwtSalt, and revokes new tokens
        db.prepare('INSERT INTO "Token" ("id", "userId", "isRevoked") VALUES (?, ?, ?)').run('t_2', 'u_batch', 0);
        const del1 = await deleteUserAccountAtomic({} as any, 'u_batch', d1);
        expect(del1.deleted).toBe(true);
        const userAfterDel = db.prepare('SELECT "githubId", "jwtSalt", "apiKeyHash" FROM "User" WHERE "id" = ?').get('u_batch') as any;
        expect(userAfterDel).toEqual({ githubId: null, jwtSalt: 2, apiKeyHash: null });
        expect((db.prepare('SELECT "isRevoked" FROM "Token" WHERE "id" = ?').get('t_2') as any).isRevoked).toBe(1);

        // 3. Replaying delete or revoke-all against deleted account returns false and leaves jwtSalt untouched
        const del2 = await deleteUserAccountAtomic({} as any, 'u_batch', d1);
        expect(del2.deleted).toBe(false);
        const revAfterDel = await revokeAllUserTokensAtomic({} as any, 'u_batch', d1);
        expect(revAfterDel.revoked).toBe(false);
        expect((db.prepare('SELECT "jwtSalt" FROM "User" WHERE "id" = ?').get('u_batch') as any).jwtSalt).toBe(2);
      } finally {
        db.close();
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

  describe('POST /api/user/api-key', () => {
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
