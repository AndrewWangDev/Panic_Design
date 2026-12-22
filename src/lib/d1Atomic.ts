import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { PrismaClient } from '@prisma/client';

export interface D1BatchResultLike {
  success?: boolean;
  meta?: { changes?: number };
  results?: unknown[];
}

export interface D1BoundStatementLike {
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run?: () => Promise<D1BatchResultLike>;
}

export interface D1DatabaseBatchLike {
  prepare(query: string): {
    bind(...values: unknown[]): D1BoundStatementLike;
  };
  batch?: <T = D1BatchResultLike>(statements: D1BoundStatementLike[]) => Promise<T[]>;
}

/**
 * Resolves the Cloudflare D1 binding (`env.DB`) when executing inside Workers / OpenNext.
 * Returns null in local Node unit tests when no D1 context is bound.
 */
export function getCloudflareD1(): D1DatabaseBatchLike | null {
  try {
    const ctx = getCloudflareContext() as { env?: { DB?: D1DatabaseBatchLike } } | undefined;
    const db = ctx?.env?.DB;
    if (db && typeof db.prepare === 'function') {
      return db;
    }
  } catch {
    // Outside Cloudflare Workers context (e.g. Vitest without @opennextjs/cloudflare mock)
  }
  return null;
}

function assertD1AvailableInProduction(d1: D1DatabaseBatchLike | null, requireBatch: boolean): void {
  if (process.env.NODE_ENV !== 'production') return;
  if (!d1 || typeof d1.prepare !== 'function') {
    throw new Error('Cloudflare D1 binding (env.DB) is required for atomic writes in production.');
  }
  if (requireBatch && typeof d1.batch !== 'function') {
    throw new Error('Cloudflare D1 binding (env.DB.batch) is required for atomic multi-statement writes in production.');
  }
}

/**
 * Atomically anonymizes an active user account, rotates jwtSalt, clears developer API keys,
 * and revokes all active tokens in a single D1 SQLite batch transaction.
 * Returns `{ deleted: false }` if the account does not exist or was already deleted.
 */
export async function deleteUserAccountAtomic(
  prisma: PrismaClient,
  userId: string,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<{ deleted: boolean }> {
  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();
  const fakeHash = crypto.randomUUID();
  const deletedEmail = `deleted_${fakeHash}@panic.design`;
  const nowIso = new Date().toISOString();

  if (d1 && typeof d1.batch === 'function') {
    const results = await d1.batch([
      d1
        .prepare(
          `UPDATE "User"
           SET "githubId" = NULL,
               "username" = 'Deleted User',
               "email" = ?,
               "avatarUrl" = NULL,
               "jwtSalt" = "jwtSalt" + 1,
               "apiKeyHash" = NULL,
               "apiKeyPrefix" = NULL,
               "apiKeyCreatedAt" = NULL,
               "updatedAt" = ?
           WHERE "id" = ? AND "githubId" IS NOT NULL`
        )
        .bind(deletedEmail, nowIso, userId),
      d1
        .prepare(
          `UPDATE "Token"
           SET "isRevoked" = 1
           WHERE "userId" = ? AND "isRevoked" = 0`
        )
        .bind(userId)
    ]);

    const changes = results[0]?.meta?.changes ?? 0;
    return { deleted: changes > 0 };
  }

  assertD1AvailableInProduction(d1, true);

  // Non-production fallback for Prisma-mocked unit tests
  if (typeof prisma.user.updateMany === 'function') {
    const [userRes] = await prisma.$transaction([
      prisma.user.updateMany({
        where: { id: userId, githubId: { not: null } },
        data: {
          githubId: null,
          username: 'Deleted User',
          email: deletedEmail,
          avatarUrl: null,
          jwtSalt: { increment: 1 },
          apiKeyHash: null,
          apiKeyPrefix: null,
          apiKeyCreatedAt: null
        }
      }),
      prisma.token.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true }
      })
    ]);
    return { deleted: (userRes?.count ?? 0) > 0 };
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: {
        githubId: null,
        username: 'Deleted User',
        email: deletedEmail,
        avatarUrl: null,
        jwtSalt: { increment: 1 },
        apiKeyHash: null,
        apiKeyPrefix: null,
        apiKeyCreatedAt: null
      }
    }),
    prisma.token.updateMany({
      where: { userId, isRevoked: false },
      data: { isRevoked: true }
    })
  ]);
  return { deleted: true };
}

/**
 * Atomically increments an active user's jwtSalt and revokes all unrevoked tokens
 * in a single D1 SQLite batch transaction.
 */
export async function revokeAllUserTokensAtomic(
  prisma: PrismaClient,
  userId: string,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<{ revoked: boolean }> {
  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();
  const nowIso = new Date().toISOString();

  if (d1 && typeof d1.batch === 'function') {
    const results = await d1.batch([
      d1
        .prepare(
          `UPDATE "User"
           SET "jwtSalt" = "jwtSalt" + 1,
               "updatedAt" = ?
           WHERE "id" = ? AND "githubId" IS NOT NULL`
        )
        .bind(nowIso, userId),
      d1
        .prepare(
          `UPDATE "Token"
           SET "isRevoked" = 1
           WHERE "userId" = ? AND "isRevoked" = 0`
        )
        .bind(userId)
    ]);

    const changes = results[0]?.meta?.changes ?? 0;
    return { revoked: changes > 0 };
  }

  assertD1AvailableInProduction(d1, true);

  if (typeof prisma.user.updateMany === 'function') {
    const [userRes] = await prisma.$transaction([
      prisma.user.updateMany({
        where: { id: userId, githubId: { not: null } },
        data: { jwtSalt: { increment: 1 } }
      }),
      prisma.token.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true }
      })
    ]);
    return { revoked: (userRes?.count ?? 0) > 0 };
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { jwtSalt: { increment: 1 } }
    }),
    prisma.token.updateMany({
      where: { userId, isRevoked: false },
      data: { isRevoked: true }
    })
  ]);
  return { revoked: true };
}

export interface RotateApiKeyParams {
  userId: string;
  apiKeyHash: string;
  apiKeyPrefix: string;
  apiKeyCreatedAt: Date;
  cascadeRevokeTokens: boolean;
}

/**
 * Atomically rotates a user's Developer API key (optionally cascading jwtSalt rotation and
 * active token revocation in one D1 SQLite batch) while guarding against deleted accounts.
 */
export async function rotateApiKeyAtomic(
  prisma: PrismaClient,
  params: RotateApiKeyParams,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<{ updated: boolean }> {
  const { userId, apiKeyHash, apiKeyPrefix, apiKeyCreatedAt, cascadeRevokeTokens } = params;
  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();
  const createdIso = apiKeyCreatedAt.toISOString();

  if (cascadeRevokeTokens && d1 && typeof d1.batch === 'function') {
    const results = await d1.batch([
      d1
        .prepare(
          `UPDATE "User"
           SET "apiKeyHash" = ?,
               "apiKeyPrefix" = ?,
               "apiKeyCreatedAt" = ?,
               "jwtSalt" = "jwtSalt" + 1,
               "updatedAt" = ?
           WHERE "id" = ? AND "githubId" IS NOT NULL`
        )
        .bind(apiKeyHash, apiKeyPrefix, createdIso, createdIso, userId),
      d1
        .prepare(
          `UPDATE "Token"
           SET "isRevoked" = 1
           WHERE "userId" = ? AND "isRevoked" = 0`
        )
        .bind(userId)
    ]);

    const changes = results[0]?.meta?.changes ?? 0;
    return { updated: changes > 0 };
  }

  if (!cascadeRevokeTokens && d1 && typeof d1.prepare === 'function') {
    const stmt = d1
      .prepare(
        `UPDATE "User"
         SET "apiKeyHash" = ?,
             "apiKeyPrefix" = ?,
             "apiKeyCreatedAt" = ?,
             "updatedAt" = ?
         WHERE "id" = ? AND "githubId" IS NOT NULL`
      )
      .bind(apiKeyHash, apiKeyPrefix, createdIso, createdIso, userId);

    if (typeof stmt.run === 'function') {
      const res = await stmt.run();
      return { updated: (res?.meta?.changes ?? 0) > 0 };
    }
  }

  assertD1AvailableInProduction(d1, cascadeRevokeTokens);

  if (cascadeRevokeTokens) {
    if (typeof prisma.user.updateMany === 'function') {
      const [userRes] = await prisma.$transaction([
        prisma.user.updateMany({
          where: { id: userId, githubId: { not: null } },
          data: {
            apiKeyHash,
            apiKeyPrefix,
            apiKeyCreatedAt,
            jwtSalt: { increment: 1 }
          }
        }),
        prisma.token.updateMany({
          where: { userId, isRevoked: false },
          data: { isRevoked: true }
        })
      ]);
      return { updated: (userRes?.count ?? 0) > 0 };
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          apiKeyHash,
          apiKeyPrefix,
          apiKeyCreatedAt,
          jwtSalt: { increment: 1 }
        }
      }),
      prisma.token.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true }
      })
    ]);
    return { updated: true };
  }

  if (typeof prisma.user.updateMany === 'function') {
    const res = await prisma.user.updateMany({
      where: { id: userId, githubId: { not: null } },
      data: {
        apiKeyHash,
        apiKeyPrefix,
        apiKeyCreatedAt
      }
    });
    return { updated: (res?.count ?? 0) > 0 };
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      apiKeyHash,
      apiKeyPrefix,
      apiKeyCreatedAt
    }
  });
  return { updated: true };
}

/**
 * Atomically revokes an active user's Developer API key while guarding against deleted accounts.
 */
export async function clearApiKeyAtomic(
  prisma: PrismaClient,
  userId: string,
  explicitD1?: D1DatabaseBatchLike | null
): Promise<{ updated: boolean }> {
  const d1 = explicitD1 !== undefined ? explicitD1 : getCloudflareD1();
  const nowIso = new Date().toISOString();

  if (d1 && typeof d1.prepare === 'function') {
    const stmt = d1
      .prepare(
        `UPDATE "User"
         SET "apiKeyHash" = NULL,
             "apiKeyPrefix" = NULL,
             "apiKeyCreatedAt" = NULL,
             "updatedAt" = ?
         WHERE "id" = ? AND "githubId" IS NOT NULL`
      )
      .bind(nowIso, userId);

    if (typeof stmt.run === 'function') {
      const res = await stmt.run();
      return { updated: (res?.meta?.changes ?? 0) > 0 };
    }
  }

  assertD1AvailableInProduction(d1, false);

  if (typeof prisma.user.updateMany === 'function') {
    const res = await prisma.user.updateMany({
      where: { id: userId, githubId: { not: null } },
      data: {
        apiKeyHash: null,
        apiKeyPrefix: null,
        apiKeyCreatedAt: null
      }
    });
    return { updated: (res?.count ?? 0) > 0 };
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      apiKeyHash: null,
      apiKeyPrefix: null,
      apiKeyCreatedAt: null
    }
  });
  return { updated: true };
}
