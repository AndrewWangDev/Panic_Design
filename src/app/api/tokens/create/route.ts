import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getPrisma } from '@/lib/prisma';
import { checkAndUpdateQuota, refundQuota, type QuotaDeductionReceipt } from '@/lib/quota';
import { SignJWT } from 'jose';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { collectConfiguredSelfHosts, isPrivateIp, isValidTargetHost, parseTargetHost, resolveGeoCoordinates, resolveHostIps, validateSameOrigin } from '@/lib/security';
import { resolveDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';
import {
  DEFAULT_JITTER_MS,
  DEFAULT_LATENCY_MS,
  JITTER_MAX_MS,
  JITTER_MIN_MS,
  LATENCY_MAX_MS,
  LATENCY_MIN_MS,
  PACKET_LOSS_MAX,
  PACKET_LOSS_MIN,
  resolveWebTtlSeconds,
} from '@/lib/chaosParams';
import {
  buildChaosJwtClaims,
  countActiveTokens,
  D1DatabaseLike,
  mintTokenWithCap,
  missingChaosJwtSecretResponse,
  requireChaosJwtSecret
} from '@/lib/tokenMinting';

const ALLOWED_FAULTS = new Set(['502', '504', '429', '444', 'latency']);
const ALLOWED_SCOPES = new Set(['Global', 'Cloud ASNs', 'Cellular', 'Cross-Region', 'Bots Only']);
const ALLOWED_DISTRIBUTIONS = new Set(['Uniform', 'Normal', 'Spikes']);
const ALLOWED_MUTILATIONS = new Set(['None', 'Unexpected EOF', 'Type Poisoning', 'Empty Shell']);

export async function POST(req: Request) {
  if (!validateSameOrigin(req)) {
    return NextResponse.json({ error: "Forbidden: Cross-Origin Request Blocked" }, { status: 403 });
  }

  let userId: string | null = null;
  let quotaDeducted = false;
  let quotaRefundToken: QuotaDeductionReceipt | Date | undefined;
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const authedUserId = session.user.id;
    userId = authedUserId;

    const prisma = getPrisma();

    // Verify active, non-deleted user early before quota deduction or state modification
    const user = await prisma.user.findFirst({
      where: {
        id: session.user.id,
        githubId: { not: null }
      },
      select: { jwtSalt: true }
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found or account deleted' }, { status: 401 });
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const { targetHost, scope, fault, latency, jitter, distribution, packetLoss, mutilationStrategy, customTtl, ttlSeconds, turnstileToken } = body ?? {};

    const cleanHost = typeof targetHost === 'string' ? targetHost.trim().toLowerCase() : '';

    if (!cleanHost || !fault) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }

    // Strict parameter whitelist & numeric bounds validation
    if (typeof fault !== 'string' || !ALLOWED_FAULTS.has(fault)) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Invalid fault type.' }, { status: 400 });
    }
    if (scope !== undefined && (typeof scope !== 'string' || !ALLOWED_SCOPES.has(scope))) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Invalid scope value.' }, { status: 400 });
    }
    if (distribution !== undefined && (typeof distribution !== 'string' || !ALLOWED_DISTRIBUTIONS.has(distribution))) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Invalid distribution value.' }, { status: 400 });
    }
    if (mutilationStrategy !== undefined && (typeof mutilationStrategy !== 'string' || !ALLOWED_MUTILATIONS.has(mutilationStrategy))) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Invalid mutilation strategy.' }, { status: 400 });
    }
    if (latency !== undefined && (typeof latency !== 'number' || !Number.isFinite(latency) || latency < LATENCY_MIN_MS || latency > LATENCY_MAX_MS)) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Latency must be between 0 and 10000 ms.' }, { status: 400 });
    }
    if (jitter !== undefined && (typeof jitter !== 'number' || !Number.isFinite(jitter) || jitter < JITTER_MIN_MS || jitter > JITTER_MAX_MS)) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Jitter must be between 0 and 10000 ms.' }, { status: 400 });
    }
    const effLatency = typeof latency === 'number' ? latency : DEFAULT_LATENCY_MS;
    const effJitter = typeof jitter === 'number' ? jitter : DEFAULT_JITTER_MS;
    if (fault === 'latency' && effJitter > effLatency) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Jitter cannot exceed base latency.' }, { status: 400 });
    }
    if (packetLoss !== undefined && (typeof packetLoss !== 'number' || !Number.isFinite(packetLoss) || packetLoss < PACKET_LOSS_MIN || packetLoss > PACKET_LOSS_MAX)) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: 'Packet loss must be between 0 and 100%.' }, { status: 400 });
    }
    const resolvedTtl = resolveWebTtlSeconds({ ttlSeconds, customTtl });
    if (!resolvedTtl.ok) {
      return NextResponse.json({ error: 'INVALID_PARAMETERS', message: resolvedTtl.message }, { status: 400 });
    }

    // SSRF & Host format protection (including official and self-hosted Control Plane / Gateway domains)
    const requestSelfHosts = collectConfiguredSelfHosts(undefined, req);
    if (!isValidTargetHost(cleanHost, requestSelfHosts)) {
      return NextResponse.json({
        error: 'INVALID_TARGET_HOST',
        message: 'Target host is invalid or resolves to a private, loopback, or restricted network.'
      }, { status: 400 });
    }

    // Turnstile Check
    const turnstileStr = typeof turnstileToken === 'string' ? turnstileToken : '';
    if (process.env.NODE_ENV !== 'development' && !turnstileStr) {
      return NextResponse.json({ error: 'Security verification missing' }, { status: 403 });
    }
    if (turnstileStr) {
      const { verifyTurnstileToken } = await import('@/lib/turnstile');
      const isValid = await verifyTurnstileToken(turnstileStr);
      if (!isValid) return NextResponse.json({ error: 'Security verification failed' }, { status: 403 });
    }

    // Pre-check dedicated signing secret and Data Plane URL config before deducting quota or writing to DB
    const { env } = getCloudflareContext();
    const authSecret = requireChaosJwtSecret(env);
    if (!authSecret) {
      return missingChaosJwtSecretResponse();
    }
    const resolvedGateway = resolveDataPlaneBaseUrl(env);
    if (!resolvedGateway.ok) {
      return NextResponse.json({
        error: 'SERVER_MISCONFIGURATION',
        message: resolvedGateway.error
      }, { status: 500 });
    }

    // Pre-flight DNS (A + AAAA) SSRF check before quota deduction or token creation
    const parsedTarget = parseTargetHost(cleanHost);
    const resolvedHost = await resolveHostIps(cleanHost);
    if (!parsedTarget?.isIp && resolvedHost.error) {
      return NextResponse.json({
        error: 'DNS_RESOLUTION_FAILED',
        message: 'DNS lookup encountered an error or network timeout. Failing closed for security.'
      }, { status: 400 });
    }
    if (!parsedTarget?.isIp && resolvedHost.ips.length === 0) {
      return NextResponse.json({
        error: 'DNS_RESOLUTION_FAILED',
        message: 'Target domain could not be resolved to any valid IP address.'
      }, { status: 400 });
    }
    if (resolvedHost.ips.some((ip) => isPrivateIp(ip))) {
      return NextResponse.json({
        error: 'SSRF_DETECTED',
        message: 'Target host resolves to a private or restricted IP address.'
      }, { status: 400 });
    }

    // Resolve the target's W3 coordinates from local GeoIP assets before signing the token.
    let w3: [number, number] | undefined = undefined;
    if (resolvedHost.primaryIp) {
      const coords = await resolveGeoCoordinates(resolvedHost.primaryIp);
      if (coords) {
        w3 = coords;
      }
    }

    // Check Quota Limit
    const quota = await checkAndUpdateQuota(session.user.id);
    if (!quota.allowed) {
      return NextResponse.json({ error: 'QUOTA_EXCEEDED', message: quota.reason }, { status: 429 });
    }
    quotaDeducted = true;
    quotaRefundToken = quota.receipt ?? new Date();

    // Check concurrent active tokens before creation (bounded by 7d max TTL window to prevent N+1 full table scan)
    const { activeCount, windowStart: maxActiveWindowStart } = await countActiveTokens(
      prisma,
      session.user.id,
      Date.now(),
      typeof user.jwtSalt === 'number' ? user.jwtSalt : undefined
    );

    if (activeCount >= 5) {
      if (quotaDeducted && userId) {
        await refundQuota(userId, quotaRefundToken);
        quotaDeducted = false;
      }
      return NextResponse.json({ error: 'CONCURRENT_CAP_EXCEEDED' }, { status: 403 });
    }

    // Canonical integer seconds authority (180–604800s) with derived ttlHours for metadata compatibility
    const { expSeconds, ttlHours } = resolvedTtl;

    // Prepare Token config JSON (persisting effLatency for consistent defaults)
    const config = JSON.stringify({
      fault,
      scope,
      latency: effLatency,
      jitter: effJitter,
      distribution,
      packetLoss,
      mutilationStrategy,
      ttlHours
    });

    const secret = new TextEncoder().encode(authSecret);

    const mintResult = await mintTokenWithCap({
      d1: (env as { DB?: D1DatabaseLike } | undefined)?.DB,
      prisma,
      userId: session.user.id,
      targetHost: cleanHost,
      config,
      issuedWithSalt: user.jwtSalt,
      maxActiveWindowStart,
      signJwt: (tokenId) => {
        const iat = Math.floor(Date.now() / 1000);
        return new SignJWT(
          buildChaosJwtClaims({
            tokenId,
            targetHost: cleanHost,
            scope: typeof scope === 'string' ? scope : 'Global',
            fault,
            latency: effLatency,
            jitter: effJitter,
            distribution: typeof distribution === 'string' ? distribution : 'Uniform',
            packetLoss: typeof packetLoss === 'number' ? packetLoss : 0,
            mutilationStrategy: typeof mutilationStrategy === 'string' ? mutilationStrategy : 'None',
            ttlHours,
            source: 'WEB_DASHBOARD',
            userId: authedUserId,
            jwtSalt: user.jwtSalt,
            w3
          })
        )
          .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
          .setIssuedAt(iat)
          .setExpirationTime(iat + expSeconds)
          .sign(secret);
      }
    });

    if (!mintResult.created) {
      if (quotaDeducted && userId) {
        try {
          await refundQuota(userId, quotaRefundToken);
        } catch {}
        quotaDeducted = false;
      }
      if (mintResult.reason === 'ACCOUNT_DELETED') {
        return NextResponse.json({
          error: 'ACCOUNT_DELETED',
          message: 'User not found or account deleted.'
        }, { status: 401 });
      }
      if (mintResult.reason === 'SALT_MISMATCH') {
        return NextResponse.json({
          error: 'TOKEN_REVOKED_CONCURRENTLY',
          message: 'Account tokens were rotated during minting. Please retry.'
        }, { status: 409 });
      }
      return NextResponse.json({
        error: 'CONCURRENT_CAP_EXCEEDED',
        message: 'Maximum limit of 5 concurrent active tokens reached.'
      }, { status: 403 });
    }

    const { jwt, tokenHint, token } = mintResult;

    // Record Audit Log for Token Minting
    if (prisma.chaosLog && typeof prisma.chaosLog.create === 'function') {
      const targetUrlHost = parsedTarget?.isIpv6 && !cleanHost.startsWith('[')
        ? `[${cleanHost}]`
        : cleanHost;
      await prisma.chaosLog.create({
        data: {
          userId: authedUserId,
          targetUrl: `https://${targetUrlHost}`,
          injectedFault: 'TOKEN_MINTED',
          source: 'WEB_DASHBOARD',
          tokenId: token.id,
          tokenHint,
          statusCode: 200,
          latencyMs: null
        }
      }).catch(err => console.warn('Failed to record web token minting audit:', err));
    }

    return NextResponse.json({
      success: true,
      jwt,
      gatewayUrl: resolvedGateway.url,
      token: {
        ...token,
        tokenHint
      }
    });
  } catch (error) {
    if (quotaDeducted && userId) {
      try {
        await refundQuota(userId, quotaRefundToken);
      } catch {}
      quotaDeducted = false;
    }
    console.error('Create Token Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
