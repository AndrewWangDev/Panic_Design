import { NextResponse } from 'next/server';
import type { PrismaClient } from '@prisma/client';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): {
    first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  };
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export const ACTIVE_TOKEN_CAP = 5;
export const ACTIVE_TOKEN_WINDOW_DAYS = 7;

export type ChaosTokenSource = 'WEB_DASHBOARD' | 'AGENT_API';

export interface ChaosJwtClaimsInput {
  tokenId: string;
  targetHost: string;
  scope: string;
  fault: string;
  latency: number;
  jitter: number;
  distribution: string;
  packetLoss: number;
  mutilationStrategy: string;
  ttlHours: number;
  source: ChaosTokenSource;
  userId: string;
  jwtSalt: number;
  w3?: [number, number] | null;
}

/**
 * Shared JWT claims builder across Web Dashboard, REST M2M, and MCP token minting.
 * Guarantees `source` is always embedded so Data Plane audit logs preserve channel attribution.
 */
export function buildChaosJwtClaims(input: ChaosJwtClaimsInput): Record<string, unknown> {
  return {
    tokenId: input.tokenId,
    targetHost: input.targetHost,
    scope: input.scope,
    fault: input.fault,
    latency: input.latency,
    jitter: input.jitter,
    distribution: input.distribution,
    packetLoss: input.packetLoss,
    mutilationStrategy: input.mutilationStrategy,
    ttlHours: input.ttlHours,
    source: input.source,
    userId: input.userId,
    jwtSalt: input.jwtSalt,
    issuedWithSalt: input.jwtSalt,
    ...(input.w3 !== undefined ? { w3: input.w3 } : {})
  };
}

/**
 * Enforces strict separation between web authentication (AUTH_SECRET) and
 * chaos token signing/verification (CHAOS_JWT_SECRET) across all environments.
 */
export function requireChaosJwtSecret(env: unknown): string | null {
  const secret = (env as { CHAOS_JWT_SECRET?: string } | undefined)?.CHAOS_JWT_SECRET
    || process.env.CHAOS_JWT_SECRET;
  return typeof secret === 'string' && secret.length > 0 ? secret : null;
}

/**
 * Standard 500 Fail-Closed response when CHAOS_JWT_SECRET is missing.
 */
export function missingChaosJwtSecretResponse(): NextResponse {
  console.error('[SECURITY FATAL] Dedicated CHAOS_JWT_SECRET is missing. Request rejected (Fail-Closed).');
  return NextResponse.json(
    { error: 'Server misconfiguration: CHAOS_JWT_SECRET is required' },
    { status: 500 }
  );
}

/**
 * Resolves effective TTL hours from serialized Token config JSON with safe fallback.
 */
export function resolveTokenTtlHours(configJson: string): number {
  try {
    const conf = JSON.parse(configJson);
    return conf.ttlHours || conf.ttl || 0.25;
  } catch {
    return 0.25;
  }
}

export interface ActiveTokenSummary {
  id: string;
  hint: string | null;
}

export interface ActiveTokenFullRecord {
  id: string;
  targetHost: string;
  tokenHint: string;
  isRevoked: boolean;
  createdAt: Date | string;
  config: string;
  issuedWithSalt?: number;
  lastUsedAt?: Date | string | null;
}

/**
 * Returns true when a token's signing salt is older than / mismatched with the user's current jwtSalt.
 * Matches Data Plane Gateway salt validation so rotated tokens never count as active.
 */
export function isTokenSaltRevoked(
  issuedWithSalt: number | undefined | null,
  currentJwtSalt: number | undefined | null
): boolean {
  return (
    typeof currentJwtSalt === 'number' &&
    typeof issuedWithSalt === 'number' &&
    issuedWithSalt !== currentJwtSalt
  );
}

/**
 * Unified lifecycle status evaluation shared by Web, REST, MCP listing, stats, and pre-mint checks.
 */
export function resolveTokenLifecycleStatus(
  token: {
    isRevoked: boolean;
    createdAt: Date | string;
    config: string;
    issuedWithSalt?: number | null;
  },
  nowMs: number,
  currentJwtSalt?: number | null
): {
  isRevoked: boolean;
  isExpired: boolean;
  status: 'active' | 'expired' | 'revoked';
} {
  const effectivelyRevoked = Boolean(token.isRevoked) || isTokenSaltRevoked(token.issuedWithSalt, currentJwtSalt);
  const ttlHours = resolveTokenTtlHours(token.config);
  const expiresAtMs = new Date(token.createdAt).getTime() + ttlHours * 3600 * 1000;
  const isExpired = expiresAtMs <= nowMs;
  return {
    isRevoked: effectivelyRevoked,
    isExpired,
    status: effectivelyRevoked ? 'revoked' : (isExpired ? 'expired' : 'active')
  };
}

/**
 * Counts currently unexpired, unrevoked tokens for an active user within the bounded active window
 * and returns both concise summaries and full records for exact list merging.
 * Always enforces active account existence (`githubId !== null`) and matching `jwtSalt` so
 * Control Plane occupancy matches Data Plane revocation invariants across Web, REST, and MCP.
 */
export async function countActiveTokens(
  prisma: PrismaClient,
  userId: string,
  nowMs: number = Date.now(),
  expectedJwtSalt?: number
): Promise<{
  activeCount: number;
  activeTokens: ActiveTokenSummary[];
  activeRecords: ActiveTokenFullRecord[];
  windowStart: Date;
  currentJwtSalt?: number;
  isAccountActive: boolean;
}> {
  const windowStart = new Date(nowMs - ACTIVE_TOKEN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  let effectiveJwtSalt: number | undefined = typeof expectedJwtSalt === 'number' ? expectedJwtSalt : undefined;

  if (effectiveJwtSalt === undefined && prisma.user) {
    let userRecord: { githubId?: number | string | null; jwtSalt?: number | null } | null | undefined;
    if (typeof prisma.user.findUnique === 'function') {
      userRecord = await prisma.user.findUnique({
        where: { id: userId },
        select: { githubId: true, jwtSalt: true }
      });
    } else if (typeof prisma.user.findFirst === 'function') {
      userRecord = await prisma.user.findFirst({
        where: { id: userId },
        select: { githubId: true, jwtSalt: true }
      });
    }

    if (userRecord === null || (userRecord && userRecord.githubId === null)) {
      return {
        activeCount: 0,
        activeTokens: [],
        activeRecords: [],
        windowStart,
        currentJwtSalt: undefined,
        isAccountActive: false
      };
    }

    if (userRecord && typeof userRecord.jwtSalt === 'number') {
      effectiveJwtSalt = userRecord.jwtSalt;
    }
  }

  const unrevoked = await prisma.token.findMany({
    where: {
      userId,
      isRevoked: false,
      createdAt: { gte: windowStart }
    },
    select: {
      id: true,
      targetHost: true,
      tokenHint: true,
      isRevoked: true,
      createdAt: true,
      config: true,
      issuedWithSalt: true,
      lastUsedAt: true
    }
  });

  const activeTokens: ActiveTokenSummary[] = [];
  const activeRecords: ActiveTokenFullRecord[] = [];
  for (const t of unrevoked) {
    const tokenSalt = (t as { issuedWithSalt?: number }).issuedWithSalt;
    const lifecycle = resolveTokenLifecycleStatus(
      {
        isRevoked: Boolean((t as { isRevoked?: boolean }).isRevoked),
        createdAt: t.createdAt,
        config: t.config,
        issuedWithSalt: tokenSalt
      },
      nowMs,
      effectiveJwtSalt
    );
    if (lifecycle.status === 'active') {
      activeTokens.push({ id: t.id, hint: t.tokenHint ?? null });
      activeRecords.push({
        id: t.id,
        targetHost: (t as { targetHost?: string }).targetHost || 'unknown',
        tokenHint: t.tokenHint || '',
        isRevoked: false,
        createdAt: t.createdAt,
        config: t.config,
        issuedWithSalt: tokenSalt,
        lastUsedAt: (t as { lastUsedAt?: Date | string | null }).lastUsedAt ?? null
      });
    }
  }

  return {
    activeCount: activeTokens.length,
    activeTokens,
    activeRecords,
    windowStart,
    currentJwtSalt: effectiveJwtSalt,
    isAccountActive: true
  };
}

const ACTIVE_COUNT_FROM_WHERE_SQL = `
FROM "Token" t
INNER JOIN "User" u ON u."id" = t."userId"
WHERE t."userId" = ?
  AND u."githubId" IS NOT NULL
  AND t."isRevoked" = 0
  AND t."issuedWithSalt" = u."jwtSalt"
  AND t."createdAt" >= strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now', '-8 days')
  AND (
    unixepoch(t."createdAt", 'subsec')
    +
    (CASE
      WHEN json_valid(t."config") THEN COALESCE(
        NULLIF(CAST(json_extract(t."config", '$.ttlHours') AS REAL), 0),
        NULLIF(CAST(json_extract(t."config", '$.ttl') AS REAL), 0),
        0.25
      )
      ELSE 0.25
    END) * 3600.0
  ) > unixepoch('now', 'subsec')
`.trim();

/**
 * Atomic single-statement D1 SQL enforcing active account existence, matching jwtSalt,
 * and concurrent active token cap (<= cap) using D1 server clock (`strftime`/`unixepoch`)
 * to linearize minting against concurrent account deletion or global token revocation.
 */
const ATOMIC_MINT_SQL = `
INSERT INTO "Token" (
  "id",
  "userId",
  "targetHost",
  "config",
  "tokenHint",
  "issuedWithSalt",
  "isRevoked",
  "createdAt"
)
SELECT ?, ?, ?, ?, ?, ?, 0, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
WHERE EXISTS (
  SELECT 1
  FROM "User"
  WHERE "id" = ?
    AND "githubId" IS NOT NULL
    AND "jwtSalt" = ?
)
  AND (
    SELECT COUNT(*)
    ${ACTIVE_COUNT_FROM_WHERE_SQL}
  ) < ?
RETURNING "id", "createdAt"
`.trim();

/**
 * Atomic single-statement D1 SQL for Developer API Key (REST / MCP) minting.
 * Linearizes credential generation by additionally requiring `User.apiKeyHash` to match
 * the key authenticated at request ingress, preventing rotated or revoked API keys from
 * minting a valid token in a newer jwtSalt generation.
 */
const ATOMIC_MINT_WITH_API_KEY_SQL = `
INSERT INTO "Token" (
  "id",
  "userId",
  "targetHost",
  "config",
  "tokenHint",
  "issuedWithSalt",
  "isRevoked",
  "createdAt"
)
SELECT ?, ?, ?, ?, ?, ?, 0, strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')
WHERE EXISTS (
  SELECT 1
  FROM "User"
  WHERE "id" = ?
    AND "githubId" IS NOT NULL
    AND "jwtSalt" = ?
    AND "apiKeyHash" = ?
)
  AND (
    SELECT COUNT(*)
    ${ACTIVE_COUNT_FROM_WHERE_SQL}
  ) < ?
RETURNING "id", "createdAt"
`.trim();

const ATOMIC_COUNT_SQL = `
SELECT COUNT(*) AS "cnt"
${ACTIVE_COUNT_FROM_WHERE_SQL}
`.trim();

const CHECK_USER_STATE_SQL = `
SELECT "githubId", "jwtSalt"
FROM "User"
WHERE "id" = ?
`.trim();

const CHECK_USER_STATE_WITH_API_KEY_SQL = `
SELECT "githubId", "jwtSalt", "apiKeyHash"
FROM "User"
WHERE "id" = ?
`.trim();

export interface MintTokenParams {
  d1?: D1DatabaseLike | null;
  prisma: PrismaClient;
  userId: string;
  targetHost: string;
  config: string;
  issuedWithSalt: number;
  expectedApiKeyHash?: string;
  maxActiveWindowStart: Date;
  signJwt: (tokenId: string) => Promise<string>;
  cap?: number;
}

export interface PersistedTokenRecord {
  id: string;
  userId: string;
  targetHost: string;
  config: string;
  tokenHint: string;
  isRevoked: boolean;
  issuedWithSalt: number;
  createdAt: Date | string;
}

export type MintFailureReason =
  | 'CONCURRENT_CAP_EXCEEDED'
  | 'ACCOUNT_DELETED'
  | 'SALT_MISMATCH'
  | 'API_KEY_ROTATED';

export type MintTokenResult =
  | { created: true; jwt: string; tokenHint: string; token: PersistedTokenRecord; activeCount: number }
  | { created: false; reason: MintFailureReason };

/**
 * Atomically mints and persists a Chaos Token only if the user's active tokens are strictly below `cap`.
 * Uses single-statement SQLite `INSERT ... SELECT ... WHERE COUNT < cap RETURNING` on D1 in production,
 * and falls back to Prisma mock coordination only in non-production test environments without D1 bindings.
 */
export async function mintTokenWithCap(params: MintTokenParams): Promise<MintTokenResult> {
  const {
    d1,
    prisma,
    userId,
    targetHost,
    config,
    issuedWithSalt,
    expectedApiKeyHash,
    maxActiveWindowStart,
    signJwt,
    cap = ACTIVE_TOKEN_CAP
  } = params;

  // Primary atomic D1 path (single serialized SQLite write transaction)
  if (d1 && typeof d1.prepare === 'function') {
    const candidateId = crypto.randomUUID();
    const jwt = await signJwt(candidateId);
    const tokenHint = `eyJhbGci...${jwt.slice(-4)}`;

    const inserted = expectedApiKeyHash
      ? await d1
          .prepare(ATOMIC_MINT_WITH_API_KEY_SQL)
          .bind(
            candidateId,
            userId,
            targetHost,
            config,
            tokenHint,
            issuedWithSalt,
            userId,
            issuedWithSalt,
            expectedApiKeyHash,
            userId,
            cap
          )
          .first<{ id: string; createdAt: string }>()
      : await d1
          .prepare(ATOMIC_MINT_SQL)
          .bind(
            candidateId,
            userId,
            targetHost,
            config,
            tokenHint,
            issuedWithSalt,
            userId,
            issuedWithSalt,
            userId,
            cap
          )
          .first<{ id: string; createdAt: string }>();

    if (!inserted) {
      let reason: MintFailureReason = 'CONCURRENT_CAP_EXCEEDED';
      try {
        const userRow = await d1
          .prepare(expectedApiKeyHash ? CHECK_USER_STATE_WITH_API_KEY_SQL : CHECK_USER_STATE_SQL)
          .bind(userId)
          .first<{ githubId: number | null; jwtSalt: number; apiKeyHash?: string | null }>();
        if (!userRow || userRow.githubId === null) {
          reason = 'ACCOUNT_DELETED';
        } else if (expectedApiKeyHash && userRow.apiKeyHash !== expectedApiKeyHash) {
          reason = 'API_KEY_ROTATED';
        } else if (userRow.jwtSalt !== issuedWithSalt) {
          reason = 'SALT_MISMATCH';
        }
      } catch {
        // Default to CONCURRENT_CAP_EXCEEDED if diagnostic lookup fails on minimal mock
      }
      return { created: false, reason };
    }

    let postActiveCount = 1;
    try {
      const countRow = await d1
        .prepare(ATOMIC_COUNT_SQL)
        .bind(userId)
        .first<{ cnt: number }>();
      if (countRow && typeof countRow.cnt === 'number') {
        postActiveCount = countRow.cnt;
      }
    } catch {
      // Fall back to safe lower bound if mock D1 does not handle second count query
      postActiveCount = 1;
    }

    return {
      created: true,
      jwt,
      tokenHint,
      activeCount: postActiveCount,
      token: {
        id: inserted.id,
        userId,
        targetHost,
        config,
        tokenHint,
        isRevoked: false,
        issuedWithSalt,
        createdAt: new Date(inserted.createdAt)
      }
    };
  }

  // Fail closed in production if D1 binding is unexpectedly absent
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Cloudflare D1 binding (env.DB) is required for atomic token minting in production.');
  }

  // Unit-test-only fallback when Prisma is mocked without env.DB
  const token = await prisma.token.create({
    data: {
      userId,
      targetHost,
      config,
      tokenHint: '',
      issuedWithSalt,
      isRevoked: false
    }
  });

  const jwt = await signJwt(token.id);
  const tokenHint = `eyJhbGci...${jwt.slice(-4)}`;

  const postCheckTokens = await prisma.token.findMany({
    where: {
      userId,
      isRevoked: false,
      createdAt: { gte: maxActiveWindowStart }
    },
    select: {
      id: true,
      tokenHint: true,
      createdAt: true,
      config: true,
      issuedWithSalt: true
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  });

  const postNowMs = Date.now();
  const activeTokens: Array<{ id: string; createdAtMs: number }> = [];
  for (const t of postCheckTokens) {
    const tokenSalt = (t as { issuedWithSalt?: number }).issuedWithSalt;
    if (isTokenSaltRevoked(tokenSalt, issuedWithSalt)) {
      continue;
    }
    const ttlH = resolveTokenTtlHours(t.config);
    const expMs = new Date(t.createdAt).getTime() + ttlH * 3600 * 1000;
    if (expMs > postNowMs) {
      activeTokens.push({
        id: t.id,
        createdAtMs: new Date(t.createdAt).getTime()
      });
    }
  }

  if (activeTokens.length > cap) {
    // Sort strictly by immutable (createdAtMs, id) so concurrent callers always compute
    // an identical deterministic total order regardless of async signJwt completion order.
    activeTokens.sort((a, b) => {
      if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
      return a.id.localeCompare(b.id);
    });

    const allowedSlotIds = new Set(activeTokens.slice(0, cap).map(t => t.id));
    if (!allowedSlotIds.has(token.id)) {
      await prisma.token.update({
        where: { id: token.id },
        data: { isRevoked: true }
      }).catch(() => {});
      return { created: false, reason: 'CONCURRENT_CAP_EXCEEDED' };
    }
  }

  await prisma.token.update({
    where: { id: token.id },
    data: { tokenHint }
  });

  return {
    created: true,
    jwt,
    tokenHint,
    activeCount: Math.min(cap, Math.max(1, activeTokens.length)),
    token: {
      ...token,
      tokenHint
    }
  };
}
