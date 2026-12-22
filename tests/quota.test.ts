import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkAndUpdateQuota, refundQuota } from '../src/lib/quota';

// Mock Prisma
const mockFindUnique = vi.fn();
const mockUpdateMany = vi.fn();
const mockUpdate = vi.fn();
const mockTransaction = vi.fn(async (ops) => {
  if (Array.isArray(ops)) return Promise.all(ops);
  return [];
});

vi.mock('../src/lib/prisma', () => ({
  getPrisma: () => ({
    $transaction: mockTransaction,
    user: {
      findUnique: mockFindUnique,
      updateMany: mockUpdateMany,
      update: mockUpdate
    }
  })
}));

describe('Quota Engine: Core Logic & Concurrency Control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return error when user is not found', async () => {
    mockFindUnique.mockResolvedValue(null);

    const result = await checkAndUpdateQuota('non-existent-user');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('User not found');
  });

  it('should block quota deduction when account is deleted (githubId is null)', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'deleted-user',
      githubId: null,
      dailyQuota: 0,
      hourlyQuota: 0,
      lastQuotaReset: new Date()
    });

    const result = await checkAndUpdateQuota('deleted-user');
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('Account deleted');
  });

  it('should grant access and atomically increment quota within limits', async () => {
    const now = new Date();
    mockFindUnique.mockResolvedValue({
      id: 'user-1',
      dailyQuota: 5,
      hourlyQuota: 2,
      lastQuotaReset: now
    });

    mockUpdateMany.mockResolvedValue({ count: 1 });

    const result = await checkAndUpdateQuota('user-1');
    expect(result.allowed).toBe(true);
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'user-1',
          dailyQuota: { lt: 100 },
          hourlyQuota: { lt: 30 }
        }),
        data: expect.objectContaining({
          dailyQuota: { increment: 1 },
          hourlyQuota: { increment: 1 }
        })
      })
    );
  });

  it('should block request when hourly limit (30) is exceeded', async () => {
    const now = new Date();
    mockFindUnique.mockResolvedValue({
      id: 'user-1',
      dailyQuota: 25,
      hourlyQuota: 30,
      lastQuotaReset: now
    });

    const result = await checkAndUpdateQuota('user-1');
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Hourly quota of 30 requests exceeded');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('should block request when daily limit (100) is exceeded', async () => {
    const now = new Date();
    mockFindUnique.mockResolvedValue({
      id: 'user-1',
      dailyQuota: 100,
      hourlyQuota: 10,
      lastQuotaReset: now
    });

    const result = await checkAndUpdateQuota('user-1');
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Daily quota of 100 requests exceeded');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('should reset counters upon crossing hourly time window', async () => {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000 * 2);
    mockFindUnique.mockResolvedValue({
      id: 'user-1',
      dailyQuota: 20,
      hourlyQuota: 30, // previously maxed out
      lastQuotaReset: oneHourAgo
    });

    mockUpdateMany.mockResolvedValue({ count: 1 });

    const result = await checkAndUpdateQuota('user-1');
    expect(result.allowed).toBe(true);
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'user-1' }),
        data: expect.objectContaining({
          dailyQuota: 21,
          hourlyQuota: 1 // reset to 1
        })
      })
    );
  });

  it('should retry and succeed when OCC conflict occurs on first attempt', async () => {
    const now = new Date();
    mockFindUnique.mockResolvedValue({
      id: 'user-1',
      dailyQuota: 5,
      hourlyQuota: 2,
      lastQuotaReset: now
    });

    // First attempt fails CAS (count 0), second attempt succeeds (count 1)
    mockUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const result = await checkAndUpdateQuota('user-1');
    expect(result.allowed).toBe(true);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
  });

  it('refundQuota should atomically decrement daily and hourly quota inside $transaction', async () => {
    mockUpdateMany.mockResolvedValue({ count: 1 });

    await refundQuota('user-1');

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1', githubId: { not: null }, dailyQuota: { gt: 0 } },
        data: { dailyQuota: { decrement: 1 } }
      })
    );
    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1', githubId: { not: null }, hourlyQuota: { gt: 0 } },
        data: { hourlyQuota: { decrement: 1 } }
      })
    );
  });

  it('refundQuota should skip hourly refund if request crossed hourly window', async () => {
    mockUpdateMany.mockResolvedValue({ count: 1 });

    const twoHoursAgoSameDay = new Date();
    twoHoursAgoSameDay.setUTCHours(twoHoursAgoSameDay.getUTCHours() - 2);

    // If crossing day happened due to negative hours in early morning, align day
    if (twoHoursAgoSameDay.getUTCDate() !== new Date().getUTCDate()) {
      twoHoursAgoSameDay.setUTCDate(new Date().getUTCDate());
      twoHoursAgoSameDay.setUTCHours(Math.max(0, new Date().getUTCHours() - 1));
    }

    // Only run if we actually have distinct hours on the same UTC day
    if (twoHoursAgoSameDay.getUTCHours() !== new Date().getUTCHours() && twoHoursAgoSameDay.getUTCDate() === new Date().getUTCDate()) {
      await refundQuota('user-1', twoHoursAgoSameDay);

      expect(mockTransaction).toHaveBeenCalledTimes(1);
      expect(mockUpdateMany).toHaveBeenCalledTimes(1);
      expect(mockUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1', githubId: { not: null }, dailyQuota: { gt: 0 } },
          data: { dailyQuota: { decrement: 1 } }
        })
      );
    }
  });

  it('refundQuota should skip both refunds if request crossed calendar day window', async () => {
    mockUpdateMany.mockResolvedValue({ count: 1 });

    const yesterday = new Date(Date.now() - 25 * 3600 * 1000);

    await refundQuota('user-1', yesterday);

    expect(mockUpdateMany).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe('Quota Engine: Real SQLite D1 Atomic Path', () => {
  const sqliteMod = (process as unknown as {
    getBuiltinModule?: (id: string) => { DatabaseSync: new (path: string) => any } | undefined;
  }).getBuiltinModule?.('node:sqlite');

  function createSqliteD1() {
    if (!sqliteMod) return null;
    const db = new sqliteMod.DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE "User" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "githubId" INTEGER,
        "dailyQuota" INTEGER NOT NULL DEFAULT 0,
        "hourlyQuota" INTEGER NOT NULL DEFAULT 0,
        "lastQuotaReset" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const d1 = {
      prepare: (query: string) => ({
        bind: (...values: unknown[]) => ({
          first: async <T = Record<string, unknown>>() => {
            const row = db.prepare(query).get(...(values as Array<string | number | null>)) as T | undefined;
            return row ?? null;
          },
          run: async () => {
            const res = db.prepare(query).run(...(values as Array<string | number | null>));
            return { success: true, meta: { changes: Number(res.changes ?? 0) } };
          }
        })
      })
    };

    return { db, d1 };
  }

  it('handles legacy SQLite space-separated timestamps, enforces 30/hour cap atomically, and normalizes to ISO UTC', async () => {
    const setup = createSqliteD1();
    if (!setup) return;
    const { db, d1 } = setup;
    try {
      // Seed with legacy SQLite CURRENT_TIMESTAMP format from an older hour (same day if possible, else previous day)
      const oldLegacyTs = new Date(Date.now() - 2 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      db.prepare(
        'INSERT INTO "User" ("id", "githubId", "dailyQuota", "hourlyQuota", "lastQuotaReset") VALUES (?, ?, ?, ?, ?)'
      ).run('u_legacy', 42, 10, 30, oldLegacyTs);

      // Fire 35 parallel requests right across the window reset
      const results = await Promise.all(
        Array.from({ length: 35 }, () => checkAndUpdateQuota('u_legacy', d1))
      );

      const allowed = results.filter(r => r.allowed);
      const blocked = results.filter(r => !r.allowed);
      expect(allowed.length).toBe(30);
      expect(blocked.length).toBe(5);
      expect(blocked.every(b => b.reason?.includes('Hourly quota of 30'))).toBe(true);

      const row = db.prepare('SELECT "dailyQuota", "hourlyQuota", "lastQuotaReset" FROM "User" WHERE "id" = ?').get('u_legacy') as {
        dailyQuota: number;
        hourlyQuota: number;
        lastQuotaReset: string;
      };
      expect(row.hourlyQuota).toBe(30);
      expect(row.lastQuotaReset).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    } finally {
      db.close();
    }
  });

  it('rejects deleted accounts and enforces daily cap of 100 in single-statement D1 SQL', async () => {
    const setup = createSqliteD1();
    if (!setup) return;
    const { db, d1 } = setup;
    try {
      const nowIso = new Date().toISOString();
      db.prepare(
        'INSERT INTO "User" ("id", "githubId", "dailyQuota", "hourlyQuota", "lastQuotaReset") VALUES (?, ?, ?, ?, ?)'
      ).run('u_del', null, 0, 0, nowIso);
      db.prepare(
        'INSERT INTO "User" ("id", "githubId", "dailyQuota", "hourlyQuota", "lastQuotaReset") VALUES (?, ?, ?, ?, ?)'
      ).run('u_daily', 99, 100, 5, nowIso);

      const delRes = await checkAndUpdateQuota('u_del', d1);
      expect(delRes).toEqual({ allowed: false, reason: 'Account deleted' });

      const dailyRes = await checkAndUpdateQuota('u_daily', d1);
      expect(dailyRes.allowed).toBe(false);
      expect(dailyRes.reason).toContain('Daily quota of 100');
    } finally {
      db.close();
    }
  });

  it('supports idempotent window-bound refundQuota and prevents cross-window pollution', async () => {
    const setup = createSqliteD1();
    if (!setup) return;
    const { db, d1 } = setup;
    try {
      const nowIso = new Date().toISOString();
      db.prepare(
        'INSERT INTO "User" ("id", "githubId", "dailyQuota", "hourlyQuota", "lastQuotaReset") VALUES (?, ?, ?, ?, ?)'
      ).run('u_ref', 77, 5, 2, nowIso);

      const deducted = await checkAndUpdateQuota('u_ref', d1);
      expect(deducted.allowed).toBe(true);
      expect(deducted.receipt).toBeDefined();

      // Double refund with same receipt must decrement only once
      await refundQuota('u_ref', deducted.receipt, d1);
      await refundQuota('u_ref', deducted.receipt, d1);

      let row = db.prepare('SELECT "dailyQuota", "hourlyQuota" FROM "User" WHERE "id" = ?').get('u_ref') as {
        dailyQuota: number;
        hourlyQuota: number;
      };
      expect(row).toEqual({ dailyQuota: 5, hourlyQuota: 2 });

      // Cross-hour stale receipt must NOT decrement current hour counter
      const staleHourReceipt = {
        dayKey: deducted.receipt!.dayKey,
        hourKey: '2000-01-01T00',
        refunded: false
      };
      await refundQuota('u_ref', staleHourReceipt, d1);
      row = db.prepare('SELECT "dailyQuota", "hourlyQuota" FROM "User" WHERE "id" = ?').get('u_ref') as {
        dailyQuota: number;
        hourlyQuota: number;
      };
      expect(row).toEqual({ dailyQuota: 4, hourlyQuota: 2 });

      // Cross-day stale receipt must NOT decrement either counter
      const staleDayReceipt = {
        dayKey: '2000-01-01',
        hourKey: '2000-01-01T00',
        refunded: false
      };
      await refundQuota('u_ref', staleDayReceipt, d1);
      row = db.prepare('SELECT "dailyQuota", "hourlyQuota" FROM "User" WHERE "id" = ?').get('u_ref') as {
        dailyQuota: number;
        hourlyQuota: number;
      };
      expect(row).toEqual({ dailyQuota: 4, hourlyQuota: 2 });
    } finally {
      db.close();
    }
  });
});
