import { revokeAllUserTokensAtomic } from '@/lib/d1Atomic';
import { DEFAULT_DATA_PLANE_URL, resolveDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';
import { getPrisma } from '@/lib/prisma';
import { checkAndUpdateQuota, refundQuota, type QuotaDeductionReceipt } from '@/lib/quota';
import { checkRateLimit } from '@/lib/rateLimit';
import {
  isPrivateIp,
  isValidTargetHost,
  parseTargetHost,
  resolveHostIps
} from '@/lib/security';
import {
  ActiveTokenSummary,
  buildChaosJwtClaims,
  countActiveTokens,
  D1DatabaseLike,
  mintTokenWithCap,
  requireChaosJwtSecret,
  resolveTokenLifecycleStatus
} from '@/lib/tokenMinting';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { SignJWT } from 'jose';
import {
  JITTER_MAX_MS,
  JITTER_MIN_MS,
  LATENCY_MAX_MS,
  LATENCY_MIN_MS,
  PACKET_LOSS_MAX,
  PACKET_LOSS_MIN,
} from '@/lib/chaosParams';

export const ALLOWED_FAULTS = new Set(['502', '504', '429', '444', 'latency']);
export const ALLOWED_SCOPES = new Set(['Global', 'Cloud ASNs', 'Cellular', 'Cross-Region', 'Bots Only']);
export const ALLOWED_DISTRIBUTIONS = new Set(['Uniform', 'Normal', 'Spikes']);
export const ALLOWED_MUTILATIONS = new Set(['None', 'Unexpected EOF', 'Type Poisoning', 'Empty Shell']);

export const GATEWAY_BASE_URL = DEFAULT_DATA_PLANE_URL;

export interface EdgeRequestMetadata {
  rayId?: string;
  edgeColo?: string;
}

export function extractEdgeMetadata(headers: Headers): EdgeRequestMetadata {
  const rayHeader = headers.get('cf-ray') || '';
  const rayColo = rayHeader.includes('-') ? rayHeader.split('-')[1]?.toUpperCase() : null;
  const edgeColo = rayColo || headers.get('cf-ipcountry') || 'EDGE';
  return {
    rayId: rayHeader || undefined,
    edgeColo
  };
}

export interface MintChaosTokenInput {
  userId: string;
  targetHost: unknown;
  scope?: unknown;
  fault: unknown;
  latency?: unknown;
  jitter?: unknown;
  distribution?: unknown;
  packetLoss?: unknown;
  mutilationStrategy?: unknown;
  customTtl?: unknown;
  edgeMeta?: EdgeRequestMetadata;
  expectedApiKeyHash?: string;
  expectedJwtSalt?: number;
  requestSelfHosts?: Iterable<string>;
}

export type MintChaosTokenResult =
  | {
      ok: true;
      data: {
        success: true;
        tokenId: string;
        tokenHint: string;
        jwtToken: string;
        gatewayUrl: string;
        expiresAt: string;
        usageExample: string;
        activeTokensCount: number;
        remainingSlots: number;
        remainingActiveSlots: number;
      };
    }
  | {
      ok: false;
      status: number;
      error: string;
      message: string;
      retryAfterSeconds?: number;
      activeTokens?: ActiveTokenSummary[];
    };

/**
 * Validates parameters, enforces shared user rate limiting (15/min), checks SSRF & quota,
 * atomically mints an ephemeral chaos JWT token, and records an AGENT_API minting audit log.
 * Shared by REST M2M endpoints and MCP tools.
 */
export async function mintChaosTokenForUser(input: MintChaosTokenInput): Promise<MintChaosTokenResult> {
  const {
    userId,
    targetHost,
    scope = 'Global',
    fault,
    latency = 0,
    jitter = 0,
    distribution = 'Uniform',
    packetLoss = 0,
    mutilationStrategy = 'None',
    customTtl,
    edgeMeta,
    expectedApiKeyHash,
    expectedJwtSalt,
    requestSelfHosts
  } = input;

  // Shared user-level rate limit across REST and MCP BEFORE DoH/D1 lookups
  const rate = checkRateLimit(`mint:${userId}`, 15, 60000);
  if (!rate.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rate.resetMs / 1000));
    return {
      ok: false,
      status: 429,
      error: 'RATE_LIMIT_EXCEEDED',
      message: `Too many token mint requests. Try again in ${retryAfterSeconds} seconds.`,
      retryAfterSeconds
    };
  }

  const cleanHost = typeof targetHost === 'string' ? targetHost.trim().toLowerCase() : '';
  if (!cleanHost || !fault) {
    return { ok: false, status: 400, error: 'MISSING_PARAMETERS', message: 'targetHost and fault are required.' };
  }

  if (typeof fault !== 'string' || !ALLOWED_FAULTS.has(fault)) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Invalid fault type.' };
  }
  if (scope !== undefined && (typeof scope !== 'string' || !ALLOWED_SCOPES.has(scope))) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Invalid scope value.' };
  }
  if (distribution !== undefined && (typeof distribution !== 'string' || !ALLOWED_DISTRIBUTIONS.has(distribution))) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Invalid distribution value.' };
  }
  if (mutilationStrategy !== undefined && (typeof mutilationStrategy !== 'string' || !ALLOWED_MUTILATIONS.has(mutilationStrategy))) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Invalid mutilation strategy.' };
  }
  if (typeof latency !== 'number' || !Number.isFinite(latency) || latency < LATENCY_MIN_MS || latency > LATENCY_MAX_MS) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Latency must be between 0 and 10000 ms.' };
  }
  if (typeof jitter !== 'number' || !Number.isFinite(jitter) || jitter < JITTER_MIN_MS || jitter > JITTER_MAX_MS) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Jitter must be between 0 and 10000 ms.' };
  }
  if (fault === 'latency' && jitter > latency) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Jitter cannot exceed base latency.' };
  }
  if (typeof packetLoss !== 'number' || !Number.isFinite(packetLoss) || packetLoss < PACKET_LOSS_MIN || packetLoss > PACKET_LOSS_MAX) {
    return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Packet loss must be between 0 and 100%.' };
  }

  let ttlHours = 0.25;
  if (customTtl !== undefined && customTtl !== null) {
    if (typeof customTtl !== 'number' || !Number.isFinite(customTtl) || customTtl < 0.05 || customTtl > 2) {
      return { ok: false, status: 400, error: 'INVALID_PARAMETERS', message: 'Agent TTL must be between 0.05 and 2 hours.' };
    }
    ttlHours = customTtl;
  }

  if (!isValidTargetHost(cleanHost, requestSelfHosts)) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_TARGET_HOST',
      message: 'Target host is invalid or resolves to a private, loopback, or restricted network.'
    };
  }

  const parsedTarget = parseTargetHost(cleanHost);
  const resolvedHost = await resolveHostIps(cleanHost);
  if (!parsedTarget?.isIp && resolvedHost.error) {
    return {
      ok: false,
      status: 400,
      error: 'DNS_RESOLUTION_FAILED',
      message: 'DNS lookup encountered an error or network timeout. Failing closed for security.'
    };
  }
  if (!parsedTarget?.isIp && resolvedHost.ips.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'DNS_RESOLUTION_FAILED',
      message: 'Target domain could not be resolved to any valid IP address.'
    };
  }
  if (resolvedHost.ips.some((ip) => isPrivateIp(ip))) {
    return {
      ok: false,
      status: 400,
      error: 'SSRF_DETECTED',
      message: 'Target host resolves to a private or restricted IP address.'
    };
  }

  const prisma = getPrisma();
  const userRecord = await prisma.user.findUnique({
    where: { id: userId },
    select: { jwtSalt: true, githubId: true, apiKeyHash: true }
  });

  if (!userRecord || userRecord.githubId === null) {
    return {
      ok: false,
      status: userRecord ? 401 : 404,
      error: userRecord ? 'ACCOUNT_DELETED' : 'USER_NOT_FOUND',
      message: userRecord ? 'User not found or account deleted' : 'User not found'
    };
  }

  if (expectedApiKeyHash && userRecord.apiKeyHash !== undefined && userRecord.apiKeyHash !== expectedApiKeyHash) {
    return {
      ok: false,
      status: 401,
      error: 'API_KEY_ROTATED',
      message: 'Developer API key has been rotated or revoked. Retry with the active API key.'
    };
  }

  if (typeof expectedJwtSalt === 'number' && typeof userRecord.jwtSalt === 'number' && userRecord.jwtSalt !== expectedJwtSalt) {
    return {
      ok: false,
      status: 409,
      error: 'TOKEN_REVOKED_CONCURRENTLY',
      message: 'Account tokens were rotated during minting. Please retry.'
    };
  }

  const effectiveJwtSalt = typeof expectedJwtSalt === 'number' ? expectedJwtSalt : userRecord.jwtSalt;

  const { activeCount, activeTokens: trulyActiveTokens, windowStart: maxActiveWindowStart } =
    await countActiveTokens(
      prisma,
      userId,
      Date.now(),
      typeof effectiveJwtSalt === 'number' ? effectiveJwtSalt : undefined
    );

  if (activeCount >= 5) {
    return {
      ok: false,
      status: 403,
      error: 'CONCURRENT_CAP_EXCEEDED',
      message: 'Account active token limit reached (5 tokens max). Revoke an existing token with DELETE /api/v1/chaos/tokens/:id before creating a new one.',
      activeTokens: trulyActiveTokens
    };
  }

  const { env } = getCloudflareContext();
  const authSecret = requireChaosJwtSecret(env);
  if (!authSecret) {
    console.error('[SECURITY FATAL] Dedicated CHAOS_JWT_SECRET is missing. Request rejected (Fail-Closed).');
    return {
      ok: false,
      status: 500,
      error: 'SERVER_MISCONFIGURATION',
      message: 'Server misconfiguration: CHAOS_JWT_SECRET is required'
    };
  }

  const resolvedGateway = resolveDataPlaneBaseUrl(env);
  if (!resolvedGateway.ok) {
    return {
      ok: false,
      status: 500,
      error: 'SERVER_MISCONFIGURATION',
      message: resolvedGateway.error
    };
  }
  const gatewayBaseUrl = resolvedGateway.url;

  const quota = await checkAndUpdateQuota(userId);
  if (!quota.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'QUOTA_EXCEEDED',
      message: quota.reason || 'Quota exceeded'
    };
  }

  let quotaDeducted = true;
  const quotaRefundToken: QuotaDeductionReceipt | Date = quota.receipt ?? new Date();

  try {
    const configStr = JSON.stringify({
      fault,
      scope,
      latency,
      jitter,
      distribution,
      packetLoss,
      mutilationStrategy,
      ttlHours
    });

    const expSeconds = Math.floor(ttlHours * 3600);
    const secret = new TextEncoder().encode(authSecret);

    const mintResult = await mintTokenWithCap({
      d1: (env as { DB?: D1DatabaseLike } | undefined)?.DB,
      prisma,
      userId,
      targetHost: cleanHost,
      config: configStr,
      issuedWithSalt: effectiveJwtSalt,
      expectedApiKeyHash,
      maxActiveWindowStart,
      signJwt: (tokenId) => {
        const iat = Math.floor(Date.now() / 1000);
        return new SignJWT(
          buildChaosJwtClaims({
            tokenId,
            targetHost: cleanHost,
            fault,
            scope: String(scope),
            latency: Number(latency),
            jitter: Number(jitter),
            distribution: String(distribution),
            packetLoss: Number(packetLoss),
            mutilationStrategy: String(mutilationStrategy),
            ttlHours,
            source: 'AGENT_API',
            userId,
            jwtSalt: effectiveJwtSalt
          })
        )
          .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
          .setIssuedAt(iat)
          .setExpirationTime(iat + expSeconds)
          .sign(secret);
      }
    });

    if (!mintResult.created) {
      await refundQuota(userId, quotaRefundToken);
      quotaDeducted = false;
      if (mintResult.reason === 'ACCOUNT_DELETED') {
        return {
          ok: false,
          status: 401,
          error: 'ACCOUNT_DELETED',
          message: 'User not found or account deleted.'
        };
      }
      if (mintResult.reason === 'API_KEY_ROTATED') {
        return {
          ok: false,
          status: 401,
          error: 'API_KEY_ROTATED',
          message: 'Developer API key has been rotated or revoked. Retry with the active API key.'
        };
      }
      if (mintResult.reason === 'SALT_MISMATCH') {
        return {
          ok: false,
          status: 409,
          error: 'TOKEN_REVOKED_CONCURRENTLY',
          message: 'Account tokens were rotated during minting. Please retry.'
        };
      }
      return {
        ok: false,
        status: 403,
        error: 'CONCURRENT_CAP_EXCEEDED',
        message: 'Maximum limit of 5 concurrent active tokens reached.'
      };
    }

    const { jwt: jwtToken, tokenHint, token, activeCount: postActiveCount } = mintResult;

    await prisma.chaosLog.create({
      data: {
        userId,
        targetUrl: cleanHost,
        injectedFault: 'TOKEN_MINTED',
        source: 'AGENT_API',
        tokenId: token.id,
        tokenHint,
        edgeColo: edgeMeta?.edgeColo || 'EDGE',
        statusCode: 200,
        latencyMs: null,
        rayId: edgeMeta?.rayId
      }
    }).catch(err => console.error('Failed to write mint audit log:', err));

    return {
      ok: true,
      data: {
        success: true,
        tokenId: token.id,
        tokenHint,
        jwtToken,
        gatewayUrl: gatewayBaseUrl,
        expiresAt: new Date(Date.now() + ttlHours * 3600 * 1000).toISOString(),
        usageExample: `curl -H "X-Chaos-Token: ${jwtToken}" ${gatewayBaseUrl}/your-endpoint`,
        activeTokensCount: postActiveCount,
        remainingSlots: Math.max(0, 5 - postActiveCount),
        remainingActiveSlots: Math.max(0, 5 - postActiveCount)
      }
    };
  } catch (error) {
    if (quotaDeducted) {
      try {
        await refundQuota(userId, quotaRefundToken);
      } catch {}
    }
    throw error;
  }
}

export interface ChaosTokenListItem {
  id: string;
  targetHost: string;
  tokenHint: string;
  isRevoked: boolean;
  isExpired: boolean;
  status: 'active' | 'expired' | 'revoked';
  createdAt: string;
}

export interface ListChaosTokensResult {
  success: true;
  activeTokensCount: number;
  remainingSlots: number;
  tokens: ChaosTokenListItem[];
}

export interface WebChaosTokenListItem extends ChaosTokenListItem {
  config: string;
  issuedWithSalt: number;
  lastUsedAt: Date | string | null;
}

interface RawTokenRow {
  id: string;
  targetHost: string;
  tokenHint: string;
  isRevoked: boolean;
  createdAt: Date | string;
  config: string;
  issuedWithSalt?: number;
  lastUsedAt?: Date | string | null;
}

async function mergeActiveAndHistoricalTokens<T extends { status: string; createdAt: Date | string }>(
  userId: string,
  now: number,
  mapRow: (row: RawTokenRow, currentJwtSalt: number | undefined) => T,
  expectedJwtSalt?: number
): Promise<{ trueActiveCount: number; tokens: T[] }> {
  const prisma = getPrisma();
  const activeSummary = await countActiveTokens(prisma, userId, now, expectedJwtSalt);
  if (!activeSummary.isAccountActive) {
    return { trueActiveCount: 0, tokens: [] };
  }

  const dbTokens = await prisma.token.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  const { activeCount: trueActiveCount, activeRecords, currentJwtSalt } = activeSummary;

  const mergedById = new Map<string, T>();
  for (const activeRec of activeRecords) {
    mergedById.set(activeRec.id, mapRow(activeRec, currentJwtSalt));
  }
  for (const hist of dbTokens) {
    if (!mergedById.has(hist.id)) {
      mergedById.set(hist.id, mapRow(hist, currentJwtSalt));
    }
  }

  const allItems = Array.from(mergedById.values());
  const activeItems = allItems
    .filter(item => item.status === 'active')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const historicalItems = allItems
    .filter(item => item.status !== 'active')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const nonActiveSlots = Math.max(0, 50 - activeItems.length);
  return {
    trueActiveCount,
    tokens: [...activeItems, ...historicalItems.slice(0, nonActiveSlots)]
  };
}

/**
 * Lists recent tokens and ensures ALL currently active (unrevoked, current-salt & unexpired) tokens
 * within the 7-day window are always included without 50-row truncation blindness.
 */
export async function listChaosTokensForUser(
  userId: string,
  expectedJwtSalt?: number
): Promise<ListChaosTokensResult> {
  const now = Date.now();
  const { trueActiveCount, tokens } = await mergeActiveAndHistoricalTokens<ChaosTokenListItem>(
    userId,
    now,
    (t, currentJwtSalt) => {
      const lifecycle = resolveTokenLifecycleStatus(t, now, currentJwtSalt);

      return {
        id: t.id,
        targetHost: t.targetHost,
        tokenHint: t.tokenHint,
        isRevoked: lifecycle.isRevoked,
        isExpired: lifecycle.isExpired,
        status: lifecycle.status,
        createdAt: new Date(t.createdAt).toISOString()
      };
    },
    expectedJwtSalt
  );

  return {
    success: true,
    activeTokensCount: trueActiveCount,
    remainingSlots: Math.max(0, 5 - trueActiveCount),
    tokens
  };
}

/**
 * Lists tokens for the Web Dashboard `/api/tokens` endpoint with full UI fields and
 * active-token preservation identical to MCP/M2M.
 */
export async function listWebChaosTokensForUser(
  userId: string,
  expectedJwtSalt?: number
): Promise<WebChaosTokenListItem[]> {
  const now = Date.now();
  const { tokens } = await mergeActiveAndHistoricalTokens<WebChaosTokenListItem>(
    userId,
    now,
    (t, currentJwtSalt) => {
      const lifecycle = resolveTokenLifecycleStatus(t, now, currentJwtSalt);

      return {
        id: t.id,
        targetHost: t.targetHost,
        tokenHint: t.tokenHint,
        config: t.config,
        isRevoked: lifecycle.isRevoked,
        isExpired: lifecycle.isExpired,
        status: lifecycle.status,
        issuedWithSalt: t.issuedWithSalt ?? 0,
        lastUsedAt: t.lastUsedAt ?? null,
        createdAt: new Date(t.createdAt).toISOString()
      };
    },
    expectedJwtSalt
  );

  return tokens;
}

export type RevokeChaosTokenResult =
  | { ok: true; data: { success: true; message: string; tokenId: string } }
  | { ok: false; status: number; error: string; message: string };

/**
 * Revokes a single token owned by `userId` and records an AGENT_API revocation audit log.
 */
export async function revokeChaosTokenForUser(
  userId: string,
  tokenId: string,
  edgeMeta?: EdgeRequestMetadata
): Promise<RevokeChaosTokenResult> {
  if (!tokenId || typeof tokenId !== 'string' || tokenId.trim().length === 0) {
    return { ok: false, status: 400, error: 'INVALID_ID', message: 'Token ID is required.' };
  }

  const prisma = getPrisma();
  const token = await prisma.token.findFirst({
    where: {
      id: tokenId.trim(),
      userId
    }
  });

  if (!token) {
    return {
      ok: false,
      status: 404,
      error: 'NOT_FOUND',
      message: 'Token not found or does not belong to this account.'
    };
  }

  if (!token.isRevoked) {
    await prisma.token.update({
      where: { id: token.id },
      data: { isRevoked: true }
    });

    await prisma.chaosLog.create({
      data: {
        userId,
        targetUrl: token.targetHost,
        injectedFault: 'TOKEN_REVOKED',
        source: 'AGENT_API',
        tokenId: token.id,
        tokenHint: token.tokenHint,
        edgeColo: edgeMeta?.edgeColo || 'EDGE',
        statusCode: 200,
        rayId: edgeMeta?.rayId
      }
    }).catch(err => console.error('Failed to log token revocation audit:', err));
  }

  return {
    ok: true,
    data: {
      success: true,
      message: 'Token revoked successfully.',
      tokenId: token.id
    }
  };
}

export type RevokeAllChaosTokensResult =
  | { ok: true; data: { success: true } }
  | { ok: false; status: 401; error: 'ACCOUNT_DELETED'; message: string; retryAfterSeconds?: undefined }
  | { ok: false; status: 429; error: 'RATE_LIMIT_EXCEEDED'; message: string; retryAfterSeconds: number };

/**
 * Atomically increments User.jwtSalt and marks all unrevoked tokens as revoked in one D1 batch transaction.
 * Enforces a shared 10 req/min rate limit per user across REST and MCP.
 */
export async function revokeAllChaosTokensForUser(
  userId: string,
  source: 'WEB_DASHBOARD' | 'AGENT_API',
  edgeMeta?: EdgeRequestMetadata
): Promise<RevokeAllChaosTokensResult> {
  const rate = checkRateLimit(`revoke-all:${userId}`, 10, 60000);
  if (!rate.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil(rate.resetMs / 1000));
    return {
      ok: false,
      status: 429,
      error: 'RATE_LIMIT_EXCEEDED',
      message: `Too many global revocation requests. Try again in ${retryAfterSeconds} seconds.`,
      retryAfterSeconds
    };
  }

  const prisma = getPrisma();
  const { revoked } = await revokeAllUserTokensAtomic(prisma, userId);
  if (!revoked) {
    return {
      ok: false,
      status: 401,
      error: 'ACCOUNT_DELETED',
      message: 'User not found or account deleted.'
    };
  }

  await prisma.chaosLog.create({
    data: {
      userId,
      targetUrl: 'ALL_ACTIVE_TOKENS',
      injectedFault: 'TOKEN_REVOKED',
      source,
      edgeColo: edgeMeta?.edgeColo || 'EDGE',
      statusCode: 200,
      rayId: edgeMeta?.rayId
    }
  }).catch(err => console.error('Failed to log global revocation audit:', err));

  return { ok: true, data: { success: true } };
}
