import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  countActiveTokens,
  isTokenSaltRevoked,
  mintTokenWithCap,
  resolveTokenLifecycleStatus
} from '../src/lib/tokenMinting';
import type { PrismaClient } from '@prisma/client';

const mockUserFindUnique = vi.fn();
const mockUserFindFirst = vi.fn();
const mockTokenFindMany = vi.fn();
const mockTokenCreate = vi.fn();
const mockTokenUpdate = vi.fn();
const mockChaosLogCreate = vi.fn();
const mockCheckAndUpdateQuota = vi.fn();
const mockRefundQuota = vi.fn();
const mockResolveHostIps = vi.fn();
const mockGetCloudflareContext = vi.fn();

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    user: {
      findUnique: mockUserFindUnique,
      findFirst: mockUserFindFirst
    },
    token: {
      findMany: mockTokenFindMany,
      create: mockTokenCreate,
      update: mockTokenUpdate
    },
    chaosLog: {
      create: mockChaosLogCreate
    }
  })
}));

vi.mock('@/lib/quota', () => ({
  checkAndUpdateQuota: (...args: unknown[]) => mockCheckAndUpdateQuota(...args),
  refundQuota: (...args: unknown[]) => mockRefundQuota(...args)
}));

vi.mock('@/lib/security', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/security')>();
  return {
    ...actual,
    resolveHostIps: (...args: unknown[]) => mockResolveHostIps(...args)
  };
});

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => mockGetCloudflareContext()
}));

const MIGRATION_FILES = [
  'prisma/migrations/0001_init.sql',
  'prisma/migrations/0002_add_quota.sql',
  'prisma/migrations/0003_add_api_key_and_audit_fields.sql',
  'prisma/migrations/0004_add_token_indexes.sql',
  'prisma/migrations/0005_add_chaoslog_executed_at_index.sql'
];

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: Array<string | number | null>): unknown;
    run(...params: Array<string | number | null>): { changes?: number | bigint };
  };
  close(): void;
}

async function createMigratedSqliteDb(): Promise<SqliteDatabaseLike> {
  const sqliteMod = (process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync: new (path: string) => SqliteDatabaseLike } | undefined;
  }).getBuiltinModule?.('node:sqlite');
  expect(sqliteMod).toBeDefined();
  const db = new sqliteMod!.DatabaseSync(':memory:');
  for (const relPath of MIGRATION_FILES) {
    const sql = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
    db.exec(sql);
  }
  return db;
}

function createRealSqliteD1Adapter(db: SqliteDatabaseLike) {
  return {
    prepare(query: string) {
      return {
        bind(...values: unknown[]) {
          const bound = values as Array<string | number | null>;
          return {
            query,
            bound,
            async first<T = Record<string, unknown>>() {
              const row = db.prepare(query).get(...bound) as T | undefined;
              return row ?? null;
            },
            async run() {
              const res = db.prepare(query).run(...bound);
              return {
                success: true,
                meta: { changes: Number(res.changes ?? 0) }
              };
            }
          };
        }
      };
    },
    async batch(statements: Array<{ query: string; bound: Array<string | number | null> }>) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = [];
        for (const stmt of statements) {
          const res = db.prepare(stmt.query).run(...stmt.bound);
          results.push({
            success: true,
            meta: { changes: Number(res.changes ?? 0) }
          });
        }
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  };
}

describe('Active token lifecycle & SQLite linearization invariants', () => {
  it('excludes stale-salt unrevoked unexpired tokens from active slot occupancy in real SQLite', async () => {
    const db = await createMigratedSqliteDb();
    try {
      const d1 = createRealSqliteD1Adapter(db);
      db.prepare(
        `INSERT INTO "User" ("id", "githubId", "jwtSalt", "apiKeyHash", "updatedAt")
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      ).run('u_stale', 1001, 2, 'hash_active_key');

      // Insert 5 unrevoked, unexpired tokens from an older jwtSalt (1 vs current 2)
      const insertToken = db.prepare(
        `INSERT INTO "Token" ("id", "userId", "targetHost", "config", "tokenHint", "issuedWithSalt", "isRevoked", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      );
      for (let i = 0; i < 5; i++) {
        insertToken.run(
          `tok_stale_${i}`,
          'u_stale',
          'example.com',
          JSON.stringify({ fault: '502', ttlHours: 24 }),
          `eyJhbGci...st0${i}`,
          1
        );
      }

      // 5 stale-salt tokens must occupy 0 active slots: minting 5 new tokens must succeed
      for (let i = 0; i < 5; i++) {
        const res = await mintTokenWithCap({
          d1,
          prisma: {} as PrismaClient,
          userId: 'u_stale',
          targetHost: 'example.com',
          config: JSON.stringify({ fault: '502', ttlHours: 1 }),
          issuedWithSalt: 2,
          expectedApiKeyHash: 'hash_active_key',
          maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
          signJwt: async (id) => `jwt.${id}.gen2`
        });
        expect(res.created).toBe(true);
        if (res.created) {
          expect(res.activeCount).toBe(i + 1);
        }
      }

      // 6th current-salt token must be rejected by the 5-slot cap
      const sixth = await mintTokenWithCap({
        d1,
        prisma: {} as PrismaClient,
        userId: 'u_stale',
        targetHost: 'example.com',
        config: JSON.stringify({ fault: '502', ttlHours: 1 }),
        issuedWithSalt: 2,
        expectedApiKeyHash: 'hash_active_key',
        maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
        signJwt: async (id) => `jwt.${id}.sixth`
      });
      expect(sixth).toEqual({ created: false, reason: 'CONCURRENT_CAP_EXCEEDED' });

      const currentSaltCount = db.prepare(
        'SELECT COUNT(*) AS cnt FROM "Token" WHERE "userId" = ? AND "issuedWithSalt" = 2 AND "isRevoked" = 0'
      ).get('u_stale') as { cnt: number };
      expect(currentSaltCount.cnt).toBe(5);
    } finally {
      db.close();
    }
  });

  it('enforces <= 5 active tokens under concurrent mint attempts in real SQLite', async () => {
    const db = await createMigratedSqliteDb();
    try {
      const d1 = createRealSqliteD1Adapter(db);
      db.prepare(
        `INSERT INTO "User" ("id", "githubId", "jwtSalt", "apiKeyHash", "updatedAt")
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      ).run('u_conc', 1002, 0, 'hash_conc_key');

      const attempts = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          mintTokenWithCap({
            d1,
            prisma: {} as PrismaClient,
            userId: 'u_conc',
            targetHost: 'example.com',
            config: JSON.stringify({ fault: '502', ttlHours: 1 }),
            issuedWithSalt: 0,
            expectedApiKeyHash: 'hash_conc_key',
            maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
            signJwt: async (id) => `jwt.${id}.${idx}`
          })
        )
      );

      const createdCount = attempts.filter((r) => r.created).length;
      const capRejected = attempts.filter((r) => !r.created && r.reason === 'CONCURRENT_CAP_EXCEEDED').length;
      expect(createdCount).toBe(5);
      expect(capRejected).toBe(5);

      const rowCount = db.prepare('SELECT COUNT(*) AS cnt FROM "Token" WHERE "userId" = ?').get('u_conc') as { cnt: number };
      expect(rowCount.cnt).toBe(5);
    } finally {
      db.close();
    }
  });

  it('linearizes API key rotation, cascade revocation, global revocation, and account deletion against minting in real SQLite', async () => {
    const db = await createMigratedSqliteDb();
    try {
      const d1 = createRealSqliteD1Adapter(db);
      db.prepare(
        `INSERT INTO "User" ("id", "githubId", "jwtSalt", "apiKeyHash", "updatedAt")
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      ).run('u_lin', 1003, 1, 'hash_key_v1');

      // 1. Non-cascade API key rotation (apiKeyHash changes, jwtSalt stays 1): old key must be rejected with API_KEY_ROTATED
      db.prepare('UPDATE "User" SET "apiKeyHash" = ? WHERE "id" = ?').run('hash_key_v2', 'u_lin');
      const rotatedKeyRes = await mintTokenWithCap({
        d1,
        prisma: {} as PrismaClient,
        userId: 'u_lin',
        targetHost: 'example.com',
        config: JSON.stringify({ fault: '502', ttlHours: 1 }),
        issuedWithSalt: 1,
        expectedApiKeyHash: 'hash_key_v1',
        maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
        signJwt: async (id) => `jwt.${id}.oldkey`
      });
      expect(rotatedKeyRes).toEqual({ created: false, reason: 'API_KEY_ROTATED' });

      // 2. Cascade rotation (both apiKeyHash and jwtSalt advance): stale key + old salt rejected with API_KEY_ROTATED
      db.prepare('UPDATE "User" SET "apiKeyHash" = ?, "jwtSalt" = "jwtSalt" + 1 WHERE "id" = ?').run('hash_key_v3', 'u_lin');
      const cascadeRes = await mintTokenWithCap({
        d1,
        prisma: {} as PrismaClient,
        userId: 'u_lin',
        targetHost: 'example.com',
        config: JSON.stringify({ fault: '502', ttlHours: 1 }),
        issuedWithSalt: 1,
        expectedApiKeyHash: 'hash_key_v2',
        maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
        signJwt: async (id) => `jwt.${id}.cascade`
      });
      expect(cascadeRes).toEqual({ created: false, reason: 'API_KEY_ROTATED' });

      // 3. Global revocation (jwtSalt advances from 2 -> 3) while current key v3 is still active: fails with SALT_MISMATCH
      db.prepare('UPDATE "User" SET "jwtSalt" = "jwtSalt" + 1 WHERE "id" = ?').run('u_lin');
      const saltMismatchRes = await mintTokenWithCap({
        d1,
        prisma: {} as PrismaClient,
        userId: 'u_lin',
        targetHost: 'example.com',
        config: JSON.stringify({ fault: '502', ttlHours: 1 }),
        issuedWithSalt: 2,
        expectedApiKeyHash: 'hash_key_v3',
        maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
        signJwt: async (id) => `jwt.${id}.salt`
      });
      expect(saltMismatchRes).toEqual({ created: false, reason: 'SALT_MISMATCH' });

      // 4. Account deletion (githubId = NULL, apiKeyHash = NULL, jwtSalt incremented): rejected with ACCOUNT_DELETED
      db.prepare(
        'UPDATE "User" SET "githubId" = NULL, "apiKeyHash" = NULL, "jwtSalt" = "jwtSalt" + 1 WHERE "id" = ?'
      ).run('u_lin');
      const deletedRes = await mintTokenWithCap({
        d1,
        prisma: {} as PrismaClient,
        userId: 'u_lin',
        targetHost: 'example.com',
        config: JSON.stringify({ fault: '502', ttlHours: 1 }),
        issuedWithSalt: 4,
        expectedApiKeyHash: 'hash_key_v3',
        maxActiveWindowStart: new Date(Date.now() - 86400 * 1000),
        signJwt: async (id) => `jwt.${id}.deleted`
      });
      expect(deletedRes).toEqual({ created: false, reason: 'ACCOUNT_DELETED' });

      const inserted = db.prepare('SELECT COUNT(*) AS cnt FROM "Token" WHERE "userId" = ?').get('u_lin') as { cnt: number };
      expect(inserted.cnt).toBe(0);
    } finally {
      db.close();
    }
  });

  it('rolls back the entire D1 batch when a mid-batch statement fails in real SQLite', async () => {
    const db = await createMigratedSqliteDb();
    try {
      const d1 = createRealSqliteD1Adapter(db);
      db.prepare(
        `INSERT INTO "User" ("id", "githubId", "jwtSalt", "apiKeyHash", "updatedAt")
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      ).run('u_batch', 1004, 5, 'hash_batch_key');
      db.prepare(
        `INSERT INTO "Token" ("id", "userId", "targetHost", "config", "tokenHint", "issuedWithSalt", "isRevoked", "createdAt")
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))`
      ).run('tok_batch_1', 'u_batch', 'example.com', JSON.stringify({ ttlHours: 1 }), 'eyJhbGci...b001', 5);

      // Inject a deterministic failure on the 2nd statement (Token UPDATE)
      db.exec(`
        CREATE TRIGGER fail_token_update
        BEFORE UPDATE ON "Token"
        BEGIN
          SELECT RAISE(ABORT, 'simulated mid-batch D1 failure');
        END;
      `);

      await expect(
        d1.batch([
          d1.prepare('UPDATE "User" SET "jwtSalt" = "jwtSalt" + 1 WHERE "id" = ?').bind('u_batch'),
          d1.prepare('UPDATE "Token" SET "isRevoked" = 1 WHERE "userId" = ? AND "isRevoked" = 0').bind('u_batch')
        ])
      ).rejects.toThrow('simulated mid-batch D1 failure');

      // Statement 1 (User.jwtSalt increment) MUST be rolled back cleanly — zero partial commit
      const userAfter = db.prepare('SELECT "jwtSalt", "githubId" FROM "User" WHERE "id" = ?').get('u_batch') as {
        jwtSalt: number;
        githubId: number | null;
      };
      const tokenAfter = db.prepare('SELECT "isRevoked" FROM "Token" WHERE "id" = ?').get('tok_batch_1') as {
        isRevoked: number;
      };
      expect(userAfter.jwtSalt).toBe(5);
      expect(userAfter.githubId).toBe(1004);
      expect(tokenAfter.isRevoked).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe('Unified active token semantics across Web, REST, MCP, and User Stats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCloudflareContext.mockReturnValue({
      env: {
        CHAOS_JWT_SECRET: 'test-unified-jwt-secret-at-least-32-chars',
        DATA_PLANE_URL: 'https://custom-gw.example.com'
      }
    });
    mockCheckAndUpdateQuota.mockResolvedValue({ allowed: true });
    mockRefundQuota.mockResolvedValue(undefined);
    mockResolveHostIps.mockResolvedValue({ ips: ['93.184.216.34'], primaryIp: '93.184.216.34', error: false });
    mockChaosLogCreate.mockResolvedValue({ id: 'log_1' });
    mockTokenCreate.mockImplementation(async ({ data }: any) => ({
      id: 'tok_new_gen2',
      ...data,
      createdAt: new Date()
    }));
    mockTokenUpdate.mockResolvedValue({});
  });

  it('treats 5 stale-salt tokens as revoked consistently across listing, stats, remaining slots, and minting', async () => {
    const now = Date.now();
    const staleTokens = Array.from({ length: 5 }, (_, i) => ({
      id: `tok_stale_${i}`,
      targetHost: 'example.com',
      tokenHint: `eyJhbGci...st${i}`,
      isRevoked: false,
      issuedWithSalt: 1,
      lastUsedAt: null,
      createdAt: new Date(now - (i + 1) * 60_000),
      config: JSON.stringify({ fault: '502', ttlHours: 24 })
    }));
    const activeToken = {
      id: 'tok_current_1',
      targetHost: 'api.example.com',
      tokenHint: 'eyJhbGci...cur1',
      isRevoked: false,
      issuedWithSalt: 2,
      lastUsedAt: null,
      createdAt: new Date(now - 10_000),
      config: JSON.stringify({ fault: 'latency', ttlHours: 24 })
    };
    const allRows = [activeToken, ...staleTokens];

    expect(isTokenSaltRevoked(1, 2)).toBe(true);
    expect(isTokenSaltRevoked(2, 2)).toBe(false);
    expect(resolveTokenLifecycleStatus(staleTokens[0], now, 2)).toMatchObject({
      isRevoked: true,
      isExpired: false,
      status: 'revoked'
    });
    expect(resolveTokenLifecycleStatus(activeToken, now, 2)).toMatchObject({
      isRevoked: false,
      isExpired: false,
      status: 'active'
    });

    const userRecord = {
      id: 'u_unified',
      githubId: 777,
      jwtSalt: 2,
      apiKeyHash: 'hash_v2',
      dailyQuota: 3,
      hourlyQuota: 1,
      lastQuotaReset: new Date(now)
    };
    mockUserFindUnique.mockResolvedValue(userRecord);
    mockUserFindFirst.mockResolvedValue(userRecord);
    mockTokenFindMany.mockResolvedValue(allRows);

    const { listChaosTokensForUser, listWebChaosTokensForUser, mintChaosTokenForUser } = await import(
      '../src/lib/services/chaosTokens'
    );
    const { getUserQuotaStats } = await import('../src/lib/services/userStats');

    // 1. REST / MCP token list
    const agentList = await listChaosTokensForUser('u_unified', 2);
    expect(agentList.activeTokensCount).toBe(1);
    expect(agentList.remainingSlots).toBe(4);
    expect(agentList.tokens.filter((t) => t.status === 'active').map((t) => t.id)).toEqual(['tok_current_1']);
    expect(agentList.tokens.filter((t) => t.id.startsWith('tok_stale_')).every((t) => t.status === 'revoked' && t.isRevoked)).toBe(true);

    // 2. Web Dashboard token list
    const webList = await listWebChaosTokensForUser('u_unified', 2);
    expect(webList.filter((t) => t.status === 'active').map((t) => t.id)).toEqual(['tok_current_1']);
    expect(webList.filter((t) => t.id.startsWith('tok_stale_')).every((t) => t.status === 'revoked' && t.isRevoked)).toBe(true);

    // 3. User Stats (/api/user/stats & MCP panic_get_quota_status)
    const stats = await getUserQuotaStats('u_unified');
    expect(stats.ok).toBe(true);
    if (stats.ok) {
      expect(stats.data.tokens).toBe(1);
    }

    // 4. Pre-mint check & minting succeed instead of being blocked by the 5 stale-salt tokens
    const mintRes = await mintChaosTokenForUser({
      userId: 'u_unified',
      targetHost: 'example.com',
      fault: '502',
      expectedApiKeyHash: 'hash_v2',
      expectedJwtSalt: 2
    });
    expect(mintRes.ok).toBe(true);
    if (mintRes.ok) {
      expect(mintRes.data.gatewayUrl).toBe('https://custom-gw.example.com');
    }

    // 5. countActiveTokens directly rejects deleted accounts (githubId === null)
    mockUserFindUnique.mockResolvedValueOnce({ githubId: null, jwtSalt: 2 });
    const deletedCount = await countActiveTokens(
      { user: { findUnique: mockUserFindUnique }, token: { findMany: mockTokenFindMany } } as unknown as PrismaClient,
      'u_deleted',
      now
    );
    expect(deletedCount.isAccountActive).toBe(false);
    expect(deletedCount.activeCount).toBe(0);
  });
});
