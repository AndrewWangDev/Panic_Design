import { getPrisma } from '@/lib/prisma';
import { getCloudflareD1, type D1DatabaseBatchLike } from '@/lib/d1Atomic';

export const DAILY_QUOTA_LIMIT = 100;
export const HOURLY_QUOTA_LIMIT = 30;

export interface QuotaDeductionReceipt {
  dayKey: string;
  hourKey: string;
  refunded: boolean;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
  receipt?: QuotaDeductionReceipt;
}

function formatUtcWindowKeys(date: Date): { dayKey: string; hourKey: string } {
  const iso = date.toISOString();
  return {
    dayKey: iso.slice(0, 10),
    hourKey: iso.slice(0, 13)
  };
}

const ATOMIC_DEDUCT_QUOTA_SQL = `
UPDATE "User"
SET
  "dailyQuota" = CASE
    WHEN COALESCE(strftime('%Y-%m-%d', "lastQuotaReset"), '') != strftime('%Y-%m-%d', 'now') THEN 1
    ELSE "dailyQuota" + 1
  END,
  "hourlyQuota" = CASE
    WHEN COALESCE(strftime('%Y-%m-%dT%H', "lastQuotaReset"), '') != strftime('%Y-%m-%dT%H', 'now') THEN 1
    ELSE "hourlyQuota" + 1
  END,
  "lastQuotaReset" = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  "updatedAt" = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE "id" = ?
  AND "githubId" IS NOT NULL
  AND (
    COALESCE(strftime('%Y-%m-%d', "lastQuotaReset"), '') != strftime('%Y-%m-%d', 'now')
    OR "dailyQuota" < ?
  )
  AND (
    COALESCE(strftime('%Y-%m-%dT%H', "lastQuotaReset"), '') != strftime('%Y-%m-%dT%H', 'now')
    OR "hourlyQuota" < ?
  )
RETURNING
  "dailyQuota",
  "hourlyQuota",
  strftime('%Y-%m-%d', "lastQuotaReset") AS "dayKey",
  strftime('%Y-%m-%dT%H', "lastQuotaReset") AS "hourKey"
`.trim();

const INSPECT_QUOTA_USER_SQL = `
SELECT
  "githubId",
  "dailyQuota",
  "hourlyQuota",
  COALESCE(strftime('%Y-%m-%d', "lastQuotaReset"), '') AS "lastDay",
  strftime('%Y-%m-%d', 'now') AS "curDay",
  COALESCE(strftime('%Y-%m-%dT%H', "lastQuotaReset"), '') AS "lastHour",
  strftime('%Y-%m-%dT%H', 'now') AS "curHour"
FROM "User"
WHERE "id" = ?
`.trim();

const ATOMIC_REFUND_QUOTA_SQL = `
UPDATE "User"
SET
  "dailyQuota" = CASE
    WHEN COALESCE(strftime('%Y-%m-%d', "lastQuotaReset"), '') = ?
      AND strftime('%Y-%m-%d', 'now') = ?
      AND "dailyQuota" > 0
    THEN "dailyQuota" - 1
    ELSE "dailyQuota"
  END,
  "hourlyQuota" = CASE
    WHEN COALESCE(strftime('%Y-%m-%dT%H', "lastQuotaReset"), '') = ?
      AND strftime('%Y-%m-%dT%H', 'now') = ?
      AND "hourlyQuota" > 0
    THEN "hourlyQuota" - 1
    ELSE "hourlyQuota"
  END,
  "updatedAt" = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE "id" = ?
  AND "githubId" IS NOT NULL
  AND (
    (COALESCE(strftime('%Y-%m-%d', "lastQuotaReset"), '') = ? AND strftime('%Y-%m-%d', 'now') = ? AND "dailyQuota" > 0)
    OR
    (COALESCE(strftime('%Y-%m-%dT%H', "lastQuotaReset"), '') = ? AND strftime('%Y-%m-%dT%H', 'now') = ? AND "hourlyQuota" > 0)
  )
`.trim();

/**
 * Validates and atomically increments user API invocation quotas.
 *
 * On Cloudflare D1 (production), executes a single-statement SQLite `UPDATE ... RETURNING`
 * anchored to D1's UTC clock (`strftime(..., 'now')`). This handles both legacy space-separated
 * SQLite timestamps (`YYYY-MM-DD HH:MM:SS`) and ISO-8601 timestamps without lost updates or
 * cross-window race conditions.
 *
 * Outside production, falls back to Prisma OCC only for unit tests that mock Prisma without `env.DB`.
 */
export async function checkAndUpdateQuota(
  userId: string,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<QuotaCheckResult> {
  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();

  // Primary atomic D1 path (single serialized SQLite statement)
  if (d1 && typeof d1.prepare === 'function') {
    const updatedRow = await d1
      .prepare(ATOMIC_DEDUCT_QUOTA_SQL)
      .bind(userId, DAILY_QUOTA_LIMIT, HOURLY_QUOTA_LIMIT)
      .first<{ dailyQuota: number; hourlyQuota: number; dayKey: string; hourKey: string }>();

    if (updatedRow) {
      return {
        allowed: true,
        receipt: {
          dayKey: updatedRow.dayKey,
          hourKey: updatedRow.hourKey,
          refunded: false
        }
      };
    }

    const userRow = await d1
      .prepare(INSPECT_QUOTA_USER_SQL)
      .bind(userId)
      .first<{
        githubId: number | null;
        dailyQuota: number;
        hourlyQuota: number;
        lastDay: string;
        curDay: string;
        lastHour: string;
        curHour: string;
      }>();

    if (!userRow) return { allowed: false, reason: 'User not found' };
    if (userRow.githubId === null) return { allowed: false, reason: 'Account deleted' };
    if (userRow.lastDay === userRow.curDay && userRow.dailyQuota >= DAILY_QUOTA_LIMIT) {
      return { allowed: false, reason: `Daily quota of ${DAILY_QUOTA_LIMIT} requests exceeded` };
    }
    if (userRow.lastHour === userRow.curHour && userRow.hourlyQuota >= HOURLY_QUOTA_LIMIT) {
      return { allowed: false, reason: `Hourly quota of ${HOURLY_QUOTA_LIMIT} requests exceeded` };
    }
    return {
      allowed: false,
      reason: `Quota exceeded (Max ${HOURLY_QUOTA_LIMIT} requests/hour, ${DAILY_QUOTA_LIMIT} requests/day)`
    };
  }

  // Fail closed in production if D1 binding is unexpectedly absent
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Cloudflare D1 binding (env.DB) is required for atomic quota updates in production.');
  }

  // Non-production fallback for Prisma-mocked unit tests
  const prisma = getPrisma();
  const MAX_RETRIES = 3;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return { allowed: false, reason: 'User not found' };
    if (user.githubId === null) return { allowed: false, reason: 'Account deleted' };

    const now = new Date();
    const lastReset = user.lastQuotaReset || new Date(0);

    const isNewDay =
      now.getUTCFullYear() !== lastReset.getUTCFullYear() ||
      now.getUTCMonth() !== lastReset.getUTCMonth() ||
      now.getUTCDate() !== lastReset.getUTCDate();

    const isNewHour = isNewDay || now.getUTCHours() !== lastReset.getUTCHours();
    const { dayKey, hourKey } = formatUtcWindowKeys(now);

    if (!isNewDay && !isNewHour) {
      if (user.dailyQuota >= DAILY_QUOTA_LIMIT) {
        return { allowed: false, reason: `Daily quota of ${DAILY_QUOTA_LIMIT} requests exceeded` };
      }
      if (user.hourlyQuota >= HOURLY_QUOTA_LIMIT) {
        return { allowed: false, reason: `Hourly quota of ${HOURLY_QUOTA_LIMIT} requests exceeded` };
      }

      const updated = await prisma.user.updateMany({
        where: {
          id: userId,
          githubId: { not: null },
          dailyQuota: { lt: DAILY_QUOTA_LIMIT },
          hourlyQuota: { lt: HOURLY_QUOTA_LIMIT }
        },
        data: {
          dailyQuota: { increment: 1 },
          hourlyQuota: { increment: 1 }
        }
      });

      if (updated.count > 0) {
        return { allowed: true, receipt: { dayKey, hourKey, refunded: false } };
      }

      const freshUser = await prisma.user.findUnique({ where: { id: userId } });
      if (freshUser && freshUser.githubId === null) {
        return { allowed: false, reason: 'Account deleted' };
      }
      if (freshUser && (freshUser.dailyQuota >= DAILY_QUOTA_LIMIT || freshUser.hourlyQuota >= HOURLY_QUOTA_LIMIT)) {
        return {
          allowed: false,
          reason: `Quota exceeded (Max ${HOURLY_QUOTA_LIMIT} requests/hour, ${DAILY_QUOTA_LIMIT} requests/day)`
        };
      }

      if (attempt < MAX_RETRIES - 1) {
        await new Promise(r => setTimeout(r, 20 + Math.random() * 30));
      }
      continue;
    }

    const newDaily = isNewDay ? 1 : user.dailyQuota + 1;
    const newHourly = isNewHour ? 1 : user.hourlyQuota + 1;

    if (newDaily > DAILY_QUOTA_LIMIT) {
      return { allowed: false, reason: `Daily quota of ${DAILY_QUOTA_LIMIT} requests exceeded` };
    }
    if (newHourly > HOURLY_QUOTA_LIMIT) {
      return { allowed: false, reason: `Hourly quota of ${HOURLY_QUOTA_LIMIT} requests exceeded` };
    }

    const updated = await prisma.user.updateMany({
      where: {
        id: userId,
        githubId: { not: null },
        lastQuotaReset: user.lastQuotaReset
      },
      data: {
        dailyQuota: newDaily,
        hourlyQuota: newHourly,
        lastQuotaReset: now
      }
    });

    if (updated.count > 0) {
      return { allowed: true, receipt: { dayKey, hourKey, refunded: false } };
    }

    if (attempt < MAX_RETRIES - 1) {
      await new Promise(r => setTimeout(r, 20 + Math.random() * 30));
    }
  }

  return { allowed: false, reason: 'Concurrent request conflict, please retry' };
}

function isQuotaReceipt(value: unknown): value is QuotaDeductionReceipt {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    'dayKey' in (value as Record<string, unknown>) &&
    'hourKey' in (value as Record<string, unknown>) &&
    'refunded' in (value as Record<string, unknown>)
  );
}

/**
 * Atomically refunds 1 request to user daily/hourly quota when a downstream operation fails.
 *
 * Accepts either the `QuotaDeductionReceipt` returned by `checkAndUpdateQuota` (with built-in
 * idempotency guard against duplicate refunds) or a legacy `Date`. On Cloudflare D1, executes
 * one atomic SQLite `UPDATE` bound to both the DB's current UTC window and the user's
 * `lastQuotaReset` window so delayed refunds never pollute a newer hour/day window.
 */
export async function refundQuota(
  userId: string,
  receiptOrDate?: QuotaDeductionReceipt | Date,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<void> {
  if (isQuotaReceipt(receiptOrDate)) {
    if (receiptOrDate.refunded) return;
    receiptOrDate.refunded = true;
  }

  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();

  try {
    if (d1 && typeof d1.prepare === 'function') {
      const { dayKey, hourKey } = isQuotaReceipt(receiptOrDate)
        ? { dayKey: receiptOrDate.dayKey, hourKey: receiptOrDate.hourKey }
        : formatUtcWindowKeys(receiptOrDate instanceof Date ? receiptOrDate : new Date());

      const stmt = d1
        .prepare(ATOMIC_REFUND_QUOTA_SQL)
        .bind(dayKey, dayKey, hourKey, hourKey, userId, dayKey, dayKey, hourKey, hourKey);

      if (typeof stmt.run === 'function') {
        await stmt.run();
      } else {
        await stmt.first();
      }
      return;
    }

    if (process.env.NODE_ENV === 'production') {
      console.error('Skipping quota refund in production: Cloudflare D1 binding (env.DB) unavailable.');
      return;
    }

    // Non-production fallback for Prisma-mocked unit tests
    const prisma = getPrisma();
    const now = new Date();
    const nowKeys = formatUtcWindowKeys(now);
    const targetKeys = isQuotaReceipt(receiptOrDate)
      ? { dayKey: receiptOrDate.dayKey, hourKey: receiptOrDate.hourKey }
      : receiptOrDate instanceof Date
        ? formatUtcWindowKeys(receiptOrDate)
        : null;

    const sameDay = !targetKeys || nowKeys.dayKey === targetKeys.dayKey;
    const sameHour = !targetKeys || nowKeys.hourKey === targetKeys.hourKey;

    const operations = [];

    if (sameDay) {
      operations.push(
        prisma.user.updateMany({
          where: {
            id: userId,
            githubId: { not: null },
            dailyQuota: { gt: 0 }
          },
          data: {
            dailyQuota: { decrement: 1 }
          }
        })
      );
    }

    if (sameHour) {
      operations.push(
        prisma.user.updateMany({
          where: {
            id: userId,
            githubId: { not: null },
            hourlyQuota: { gt: 0 }
          },
          data: {
            hourlyQuota: { decrement: 1 }
          }
        })
      );
    }

    if (operations.length > 0) {
      await prisma.$transaction(operations);
    }
  } catch (err) {
    console.error('Failed to refund quota for user:', userId, err);
  }
}
