import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getPrisma } from '@/lib/prisma';
import { isPrivateIp, resolveGeoCoordinates, resolveHostIps, validateSameOrigin } from '@/lib/security';
import { checkRateLimit } from '@/lib/rateLimit';
import { jwtVerify } from 'jose';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { missingChaosJwtSecretResponse, requireChaosJwtSecret } from '@/lib/tokenMinting';
import { isValidNonZeroCoord, parseCoordHeader, resolveTelemetryW1 } from '@/lib/chaosParams';
import { resolveDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';
import type { QuotaDeductionReceipt } from '@/lib/quota';

async function resolveHostIp(rawHost: string): Promise<string | null> {
  const { ips, primaryIp } = await resolveHostIps(rawHost);
  const blockedIp = ips.find((ip) => isPrivateIp(ip));
  if (blockedIp) {
    return blockedIp;
  }
  return primaryIp;
}

export async function POST(req: Request) {
  let quotaDeducted = false;
  let quotaRefundToken: QuotaDeductionReceipt | Date | null = null;
  let userId: string | null = null;
  try {
    if (!validateSameOrigin(req)) {
      return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
    }

    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const prisma = getPrisma();
    const activeUser = await prisma.user.findFirst({
      where: { id: session.user.id, githubId: { not: null } }
    });
    if (!activeUser) {
      return NextResponse.json({ error: 'Unauthorized: Account deleted or inactive' }, { status: 401 });
    }

    // In-memory sliding-window burst protection: max 5 probe requests per 10s per user.
    const probeRate = checkRateLimit(`probe:${session.user.id}`, 5, 10000);
    if (!probeRate.allowed) {
      return NextResponse.json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Probe test frequency exceeded. Please wait a few seconds before testing again.'
      }, {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil(probeRate.resetMs / 1000)) }
      });
    }

    let body: { token?: unknown };
    try {
      body = (await req.json()) as { token?: unknown };
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }
    const token = body && typeof body === 'object' ? body.token : undefined;
    if (!token || typeof token !== 'string') {
      return NextResponse.json({ error: 'Missing token' }, { status: 400 });
    }

    // Cryptographic JWT verification using dedicated CHAOS_JWT_SECRET across all environments
    const { env } = getCloudflareContext();
    const authSecret = requireChaosJwtSecret(env);
    if (!authSecret) {
      return missingChaosJwtSecretResponse();
    }

    let payload: Record<string, unknown> & {
      userId?: string;
      targetHost?: string;
      fault?: string;
      latency?: number;
      jitter?: number;
      w3?: [number, number];
    };
    try {
      const secret = new TextEncoder().encode(authSecret);
      const verified = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      payload = verified.payload as typeof payload;
    } catch {
      return NextResponse.json({
        error: 'INVALID_TOKEN',
        message: 'Chaos Token signature is invalid or expired.'
      }, { status: 400 });
    }

    // Verify token ownership
    if (payload.userId !== session.user.id) {
      return NextResponse.json({
        error: 'FORBIDDEN',
        message: 'Token does not belong to current authenticated session.'
      }, { status: 403 });
    }

    // Validate Data Plane URL configuration before deducting quota or dispatching tokens
    const resolvedGateway = resolveDataPlaneBaseUrl(env);
    if (!resolvedGateway.ok) {
      return NextResponse.json({
        error: 'SERVER_MISCONFIGURATION',
        message: resolvedGateway.error
      }, { status: 500 });
    }

    // Check rate limiting quota
    const { checkAndUpdateQuota } = await import('@/lib/quota');
    const quota = await checkAndUpdateQuota(session.user.id);
    if (!quota.allowed) {
      return NextResponse.json({ error: 'QUOTA_EXCEEDED', message: quota.reason }, { status: 429 });
    }
    quotaDeducted = true;
    quotaRefundToken = quota.receipt ?? new Date();
    userId = session.user.id;

    const baseUrl = resolvedGateway.url;
    const gatewayUrl = `${baseUrl}/`;
    
    const startTime = Date.now();
    let status = 0;
    let statusText = '';
    let responseBody = '';
    let bodyReadFailed = false;
    let resHeaders: Headers = new Headers();

    // Dynamically calculate probe timeout based on injected latency and jitter parameters.
    const cfgLatency = typeof payload.latency === 'number' ? payload.latency : 0;
    const cfgJitter = typeof payload.jitter === 'number' ? payload.jitter : 0;
    const maxChaosDelay = (payload.fault === 'latency') ? (cfgLatency + cfgJitter) : 0;
    const probeTimeoutMs = Math.min(30000, Math.max(10000, Math.floor(maxChaosDelay * 1.5) + 4000));
    
    try {
      const res = await fetch(gatewayUrl, {
        method: 'GET',
        headers: {
          'Accept': '*/*',
          'X-Chaos-Token': token
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(probeTimeoutMs)
      });
      status = res.status;
      statusText = res.statusText;
      resHeaders = res.headers;

      // Stream read up to 64KB to prevent Cloudflare Worker OOM on large upstream responses.
      const MAX_PREVIEW_BYTES = 64 * 1024;
      if (res.body) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        let isTruncated = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            if (totalBytes + value.length > MAX_PREVIEW_BYTES) {
              const remaining = MAX_PREVIEW_BYTES - totalBytes;
              if (remaining > 0) chunks.push(value.slice(0, remaining));
              totalBytes += remaining;
              isTruncated = true;
              await reader.cancel().catch(error => console.warn('Failed to cancel the response preview:', error));
              break;
            }
            chunks.push(value);
            totalBytes += value.length;
          }
        }

        const decoder = new TextDecoder('utf-8');
        const fullBuffer = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
          fullBuffer.set(chunk, offset);
          offset += chunk.length;
        }
        responseBody = decoder.decode(fullBuffer);
        if (isTruncated) {
          responseBody += '\n... [Response body truncated: exceeded 64KB preview limit]';
        }
      } else {
        responseBody = '';
      }
    } catch (error: unknown) {
      if (status !== 0) {
        // Fetch already returned the Gateway status and headers. Only the body read failed.
        bodyReadFailed = true;
        console.error('Data Plane response body read failed:', error);
      } else {
        console.error('Data Plane probe failed:', error);
        const errObj = (error && typeof error === 'object' ? error : null) as { name?: string; message?: string } | null;
        const isTimeout = errObj?.name === 'TimeoutError' || Boolean(errObj?.message && errObj.message.toLowerCase().includes('timeout'));
        status = isTimeout ? 504 : 503;
        statusText = isTimeout
          ? `Gateway Timeout (Exceeded ${probeTimeoutMs / 1000}s probe window)`
          : 'Service Unavailable (Data Plane offline)';
        responseBody = isTimeout
          ? `Upstream data plane probe timed out after ${probeTimeoutMs / 1000}s. Your configured chaos latency (${maxChaosDelay}ms) plus network RTT exceeded the probe window.`
          : 'Upstream data plane unreachable or timed out.';
      }
    }
    
    const t1_total = Date.now() - startTime;

    const executedFault = resHeaders.get('X-Chaos-Executed-Fault');
    const hasReportedColo = resHeaders.has('x-panic-colo') && resHeaders.get('x-panic-colo') !== 'UNKNOWN';
    // An execution header still confirms Gateway processing when the body failed and the colo is unknown.
    const hasChaosTelemetry = hasReportedColo || (bodyReadFailed && Boolean(executedFault));
    const isGatewayRejection = !hasChaosTelemetry && (status === 401 || status === 403);

    let cachedTargetIpPromise: Promise<string | null> | null = null;
    const resolveTargetIpOnce = (): Promise<string | null> => {
      if (!payload.targetHost) return Promise.resolve(null);
      if (!cachedTargetIpPromise) {
        cachedTargetIpPromise = resolveHostIp(payload.targetHost).catch(() => null);
      }
      return cachedTargetIpPromise;
    };

    // If gateway itself rejected the token or is unreachable, do not fabricate telemetry and refund quota
    if (!hasChaosTelemetry) {
      const { refundQuota } = await import('@/lib/quota');
      await refundQuota(session.user.id, quotaRefundToken || undefined).catch(() => {});
      quotaDeducted = false;

      return NextResponse.json({
        success: false,
        gatewayUrl: baseUrl,
        status: status || 503,
        statusText: bodyReadFailed ? statusText : statusText || 'Service Unavailable',
        isAuthError: isGatewayRejection,
        isGatewayError: true,
        bodyReadFailed,
        totalLatency: t1_total,
        telemetry: null,
        executedFault: null,
        chaosReason: null,
        chaosClientContext: null,
        mutilatedStrategy: null,
        resolvedIp: (await resolveTargetIpOnce()) || 'Unresolved',
        responseBody
      });
    }

    // Extract colo and abort reasons before resolving W1 coordinates.
    const colo = resHeaders.get('x-panic-colo') || 'UNKNOWN';
    const chaosReason = resHeaders.get('X-Chaos-Reason');
    const chaosClientContext = resHeaders.get('X-Chaos-Client-Context');
    const mutilatedStrategy = resHeaders.get('X-Chaos-Mutilated') || resHeaders.get('x-chaos-mutilated');

    // Extract headers for valid edge chaos telemetry
    const hdrW1 = resHeaders.get('x-panic-w1');
    const hdrW3 = resHeaders.get('x-panic-w3');
    const hdrT2 = resHeaders.get('x-panic-t2');
    const hdrT3 = resHeaders.get('x-panic-t3');

    const { w1, w1Source } = resolveTelemetryW1(hdrW1, colo);
    let w3: [number, number] | null = null;
    let t2 = 0;
    let t3 = 0;

    if (hdrT2) t2 = Math.max(0, Number(hdrT2) || 0);
    if (hdrT3) t3 = Math.max(0, Number(hdrT3) || 0);

    // W3 fallback for missing or incomplete data plane headers
    const parsedHdrW3 = parseCoordHeader(hdrW3);
    if (parsedHdrW3) {
      w3 = parsedHdrW3;
    } else if (isValidNonZeroCoord(payload.w3)) {
      w3 = payload.w3;
    } else if (payload.targetHost) {
      try {
        const address = await resolveTargetIpOnce();
        if (address && !isPrivateIp(address)) {
          const coords = await resolveGeoCoordinates(address);
          w3 = isValidNonZeroCoord(coords) ? coords : null;
        }
      } catch (geoErr) {
        console.warn('Fallback W3 resolution failed:', geoErr);
        w3 = null;
      }
    }

    // Calculate Final Timings
    const t1_total_net = t1_total;
    
    // Calculate one-way trips for visual map scaling
    const t3_visual = t3 / 2; // W2 -> W3 single trip
    let t1_visual = (t1_total_net - t2 - t3) / 2; // W1 -> W2 single trip
    if (t1_visual < 5) t1_visual = 5; // Prevent negative rendering visually

    // Resolve IP purely for terminal visual logging (reuses the single DoH lookup above)
    let resolvedIp = 'Unknown IP';
    if (payload.targetHost) {
      const address = await resolveTargetIpOnce();
      resolvedIp = address || 'Unresolved';
    }

    // In this CF-to-CF architecture, request.cf is passed through so W1 and W2 share the same physical colo.
    const w1_colo = colo;
    
    return NextResponse.json({
      success: !bodyReadFailed,
      gatewayUrl: baseUrl,
      status,
      statusText,
      isAuthError: false,
      isGatewayError: false,
      bodyReadFailed,
      totalLatency: t1_total_net,
      telemetry: {
         w1,
         w1Source,
         w3,
         t1: t1_visual,
         t2: t2,
         t3: t3_visual,
         colo,
         w1_colo,
         executedFault
      },
      executedFault,
      chaosReason,
      chaosClientContext,
      mutilatedStrategy,
      resolvedIp,
      responseBody
    });

  } catch (err) {
    if (quotaDeducted && userId && quotaRefundToken) {
      try {
        const { refundQuota } = await import('@/lib/quota');
        await refundQuota(userId, quotaRefundToken);
      } catch (refundErr) {
        console.error('Failed to refund quota in test error:', refundErr);
      }
    }
    console.error('Test injection error:', err);
    return NextResponse.json({ error: 'Failed to run injection test' }, { status: 500 });
  }
}
