import { getPrisma } from '@/lib/prisma';
import { checkRateLimit } from '@/lib/rateLimit';
import { parseTargetHost } from '@/lib/security';
import {
  DEFAULT_DISTRIBUTION,
  EXECUTED_FAULT_MUTATION_PREFIX,
  LATENCY_FAMILY_EXECUTED_FAULTS,
  NON_INJECTION_LOG_FAULTS,
  PASSTHROUGH_FAMILY_LOG_FAULTS,
} from '@/lib/chaosParams';

export interface QueryAuditLogsInput {
  userId: string;
  page?: number;
  limit?: number;
  source?: string | null;
  fault?: string | null;
  target?: string | null;
}

export interface AuditLogItem {
  id: string;
  source: string;
  targetUrl: string;
  injectedFault: string;
  faultPolicy: {
    fault: string;
    latency: number;
    jitter: number;
    packetLoss: number;
    distribution: string;
    mutilationStrategy: string;
  };
  tokenId: string | null;
  tokenHint: string;
  edgeColo: string;
  statusCode: number | null;
  latencyMs: number | null;
  rayId: string | null;
  executedAt: string;
}

export interface AuditLogsPayload {
  success: true;
  logs: AuditLogItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    totalInjections: number;
    todayInjections: number;
    totalAuditEvents: number;
    topTargets: Array<{ target: string; count: number }>;
    faultCounts: Record<string, number>;
    sampledRecords: number;
    isSampled: boolean;
  };
}

export type QueryAuditLogsResult =
  | { ok: true; data: AuditLogsPayload }
  | { ok: false; status: 429; error: 'RATE_LIMIT_EXCEEDED'; message: string; retryAfterSeconds: number };

function normalizeExtractedHostname(rawHostname: string): string {
  const lower = rawHostname.trim().toLowerCase();
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower;
}

/**
 * Normalizes targetUrl values across Web (`https://host:port`), Gateway (`https://host:port/path`),
 * and Agent/MCP (`host:port` / IPv6) into a consistent unbracketed hostname for topTargets aggregation.
 */
export function extractTargetHostname(rawTarget: string | null | undefined): string {
  const value = (rawTarget || '').trim();
  if (!value) return 'unknown';

  if (value.startsWith('http://') || value.startsWith('https://')) {
    try {
      return normalizeExtractedHostname(new URL(value).hostname);
    } catch {
      const withoutScheme = value.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
      const fallbackParsed = parseTargetHost(withoutScheme);
      return fallbackParsed?.hostname || normalizeExtractedHostname(withoutScheme) || value;
    }
  }

  const parsed = parseTargetHost(value);
  return parsed?.hostname || normalizeExtractedHostname(value);
}

/**
 * Queries paginated chaos audit logs and aggregated KPI summary metrics for a user.
 * Enforces a shared 30 req/min rate limit across GET /api/audit/logs and MCP `panic_query_audit_logs`.
 */
export async function queryAuditLogsForUser(input: QueryAuditLogsInput): Promise<QueryAuditLogsResult> {
  const { userId, source, fault, target } = input;

  const rateCheck = checkRateLimit(`audit-logs:${userId}`, 30, 60000);
  if (!rateCheck.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many audit log requests. Please limit polling interval.',
      retryAfterSeconds: Math.max(2, Math.ceil(rateCheck.resetMs / 1000))
    };
  }

  const page = typeof input.page === 'number' && Number.isFinite(input.page) && input.page >= 1 ? Math.floor(input.page) : 1;
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit)
    ? Math.min(Math.max(Math.floor(input.limit), 1), 100)
    : 25;
  const skip = (page - 1) * limit;

  const prisma = getPrisma();

  const where: Record<string, unknown> = { userId };
  if (source) where.source = source;
  if (fault) {
    if (fault === 'latency') {
      where.injectedFault = { in: [...LATENCY_FAMILY_EXECUTED_FAULTS] };
    } else if (fault === 'PASSTHROUGH') {
      where.injectedFault = { in: [...PASSTHROUGH_FAMILY_LOG_FAULTS] };
    } else {
      where.injectedFault = fault;
    }
  }
  if (target) where.targetUrl = { contains: target };

  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const excludedNonInjectionFaults = Array.from(NON_INJECTION_LOG_FAULTS);
  const actualInjectionWhere = {
    userId,
    injectedFault: { notIn: excludedNonInjectionFaults }
  };

  const [logs, filteredCount, totalInjectionsCount, todayInjectionsCount, totalAuditEventsCount, allUserLogs] = await Promise.all([
    prisma.chaosLog.findMany({
      where,
      orderBy: { executedAt: 'desc' },
      take: limit,
      skip
    }),
    prisma.chaosLog.count({ where }),
    prisma.chaosLog.count({ where: actualInjectionWhere }),
    prisma.chaosLog.count({
      where: {
        ...actualInjectionWhere,
        executedAt: { gte: todayStart }
      }
    }),
    prisma.chaosLog.count({ where: { userId } }),
    prisma.chaosLog.findMany({
      where: { userId },
      select: { injectedFault: true, targetUrl: true, tokenId: true, latencyMs: true },
      orderBy: { executedAt: 'desc' },
      take: 500
    })
  ]);

  const allTokenIdCandidates = [
    ...allUserLogs.map(l => l.tokenId),
    ...logs.map(l => l.tokenId)
  ].filter((id): id is string => Boolean(id));
  const tokenIds = Array.from(new Set(allTokenIdCandidates));
  const tokenConfigMap: Record<string, Record<string, unknown>> = {};

  if (tokenIds.length > 0 && (prisma as unknown as { token?: { findMany?: unknown } }).token?.findMany) {
    try {
      const CHUNK_SIZE = 50;
      const chunks: string[][] = [];
      for (let i = 0; i < tokenIds.length; i += CHUNK_SIZE) {
        chunks.push(tokenIds.slice(i, i + CHUNK_SIZE));
      }
      const tokenQueryResults = await Promise.all(
        chunks.map(chunk =>
          prisma.token.findMany({
            where: { id: { in: chunk } },
            select: { id: true, config: true }
          })
        )
      );
      for (const tokenGroup of tokenQueryResults) {
        for (const t of tokenGroup) {
          try {
            tokenConfigMap[t.id] = JSON.parse(t.config);
          } catch {}
        }
      }
    } catch (tokenErr) {
      console.warn('Failed to batch query token configs for logs:', tokenErr);
    }
  }

  const faultCounts: Record<string, number> = {};
  const targetCounts: Record<string, number> = {};
  const addFaultFacet = (facet: string) => {
    faultCounts[facet] = (faultCounts[facet] || 0) + 1;
  };

  for (const item of allUserLogs) {
    const executed = item.injectedFault;

    // `faultCounts` is an actual executed fault dimension breakdown within the recent
    // 500-event sampling window, derived strictly from recorded execution facts
    // (`injectedFault` + `latencyMs`), never inferred from `Token.config`.
    // Compound delay+mutation outcomes increment both `<Strategy>` and `latency`.
    if (executed && !NON_INJECTION_LOG_FAULTS.has(executed)) {
      if (executed === 'DROP_444') {
        addFaultFacet('drop');
      } else if (executed.startsWith(EXECUTED_FAULT_MUTATION_PREFIX)) {
        const strategy = executed.slice(EXECUTED_FAULT_MUTATION_PREFIX.length);
        if (strategy) addFaultFacet(strategy);
        if (typeof item.latencyMs === 'number' && item.latencyMs > 0) {
          addFaultFacet('latency');
        }
      } else if (executed === 'latency') {
        addFaultFacet('latency');
      } else {
        addFaultFacet(executed);
      }
    }

    if (executed !== 'TOKEN_REVOKED') {
      const host = extractTargetHostname(item.targetUrl);
      if (host && host !== 'unknown' && host !== 'all_active_tokens') {
        targetCounts[host] = (targetCounts[host] || 0) + 1;
      }
    }
  }

  const sortedTargets = Object.entries(targetCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([targetHost, count]) => ({ target: targetHost, count }));

  return {
    ok: true,
    data: {
      success: true,
      logs: logs.map(l => {
        let derivedColo = l.edgeColo;
        if (!derivedColo || derivedColo === 'UNKNOWN' || derivedColo === 'ANYCAST' || derivedColo === 'GLOBAL-EDGE') {
          if (l.rayId && l.rayId.includes('-')) {
            derivedColo = l.rayId.split('-')[1]?.toUpperCase() || null;
          }
        }
        if (!derivedColo || derivedColo === 'UNKNOWN' || derivedColo === 'ANYCAST') {
          derivedColo = 'EDGE';
        }

        const cleanTarget = l.targetUrl || '';
        const cleanTokenHint = l.tokenHint || '';

        let conf = (l.tokenId && tokenConfigMap[l.tokenId]) || null;
        const logWithToken = l as unknown as { token?: { config?: string } };
        if (!conf && logWithToken.token?.config) {
          try {
            conf = JSON.parse(logWithToken.token.config);
          } catch {}
        }

        const isOutcomeOverride =
          NON_INJECTION_LOG_FAULTS.has(l.injectedFault) ||
          l.injectedFault === 'DROP_444' ||
          l.injectedFault.startsWith(EXECUTED_FAULT_MUTATION_PREFIX);
        const effectiveFault = isOutcomeOverride ? l.injectedFault : (String(conf?.fault || '') || l.injectedFault);

        const faultPolicy = conf
          ? {
              fault: effectiveFault,
              latency: typeof conf.latency === 'number' ? conf.latency : (l.latencyMs ?? 0),
              jitter: typeof conf.jitter === 'number' ? conf.jitter : 0,
              packetLoss: typeof conf.packetLoss === 'number' ? conf.packetLoss : 0,
              distribution: typeof conf.distribution === 'string' ? conf.distribution : DEFAULT_DISTRIBUTION,
              mutilationStrategy: typeof conf.mutilationStrategy === 'string' ? conf.mutilationStrategy : 'None'
            }
          : {
              fault: effectiveFault,
              latency: l.latencyMs ?? 0,
              jitter: 0,
              packetLoss: 0,
              distribution: DEFAULT_DISTRIBUTION,
              mutilationStrategy: 'None'
            };

        return {
          id: l.id,
          source: l.source,
          targetUrl: cleanTarget,
          injectedFault: l.injectedFault,
          faultPolicy,
          tokenId: l.tokenId,
          tokenHint: cleanTokenHint,
          edgeColo: derivedColo,
          statusCode: l.statusCode,
          latencyMs: l.latencyMs,
          rayId: l.rayId,
          executedAt: l.executedAt.toISOString()
        };
      }),
      pagination: {
        page,
        limit,
        total: filteredCount,
        totalPages: Math.ceil(filteredCount / limit)
      },
      summary: {
        totalInjections: totalInjectionsCount,
        todayInjections: todayInjectionsCount,
        totalAuditEvents: totalAuditEventsCount,
        topTargets: sortedTargets,
        faultCounts,
        sampledRecords: allUserLogs.length,
        isSampled: totalAuditEventsCount > 500
      }
    }
  };
}
