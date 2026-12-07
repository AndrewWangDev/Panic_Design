import { EDGE_TOPOLOGY, findBestColo, interpolateGreatCircle } from '@/lib/lgpa';

/**
 * Shared Chaos Parameter boundaries, canonical integer-second TTL helpers,
 * execution outcome constants, and LGPA telemetry validation utilities.
 */

export const LATENCY_MIN_MS = 0;
export const LATENCY_MAX_MS = 10000;
export const JITTER_MIN_MS = 0;
export const JITTER_MAX_MS = 10000;
export const PACKET_LOSS_MIN = 0;
export const PACKET_LOSS_MAX = 100;

export const DEFAULT_LATENCY_MS = 50;
export const DEFAULT_JITTER_MS = 0;
export const DEFAULT_PACKET_LOSS = 0;
export const DEFAULT_DISTRIBUTION = 'Uniform' as const;

export const WEB_TTL_HOURS_MIN = 0.05;
export const WEB_TTL_HOURS_MAX = 168;
export const WEB_TTL_MINUTES_MIN = 3;
export const WEB_TTL_MINUTES_MAX = 10080;
export const WEB_TTL_SECONDS_MIN = 180;
export const WEB_TTL_SECONDS_MAX = 604800;

export type TtlPreset = '15m' | '1h' | '12h' | '24h' | 'custom';

export const PRESET_TTL_MINUTES: Record<Exclude<TtlPreset, 'custom'>, number> = {
  '15m': 15,
  '1h': 60,
  '12h': 720,
  '24h': 1440,
};

export const PRESET_TTL_HOURS: Record<Exclude<TtlPreset, 'custom'>, number> = {
  '15m': 0.25,
  '1h': 1,
  '12h': 12,
  '24h': 24,
};

/**
 * Converts validated integer minutes (3–10080) into exact canonical integer seconds.
 */
export function minutesToTtlSeconds(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < WEB_TTL_MINUTES_MIN || minutes > WEB_TTL_MINUTES_MAX) {
    throw new RangeError(`TTL minutes must be an integer between ${WEB_TTL_MINUTES_MIN} and ${WEB_TTL_MINUTES_MAX}.`);
  }
  return minutes * 60;
}

/**
 * Resolves exact canonical integer TTL seconds and derived hours for Web token creation.
 * Explicit contract:
 * - When `ttlSeconds` is provided (including `null`), it must be an integer in [180, 604800].
 * - When `customTtl` is provided (including `null`), it must be a finite number in [0.05, 168].
 * - When BOTH are provided, rejects conflicting payloads differing by > 30s (allowing 2-decimal UI hour rounding).
 */
export function resolveWebTtlSeconds(input: {
  ttlSeconds?: unknown;
  customTtl?: unknown;
}): { ok: true; expSeconds: number; ttlHours: number } | { ok: false; message: string } {
  const hasTtlSeconds = input.ttlSeconds !== undefined;
  const hasCustomTtl = input.customTtl !== undefined;

  if (hasTtlSeconds) {
    if (
      typeof input.ttlSeconds !== 'number' ||
      !Number.isInteger(input.ttlSeconds) ||
      input.ttlSeconds < WEB_TTL_SECONDS_MIN ||
      input.ttlSeconds > WEB_TTL_SECONDS_MAX
    ) {
      return {
        ok: false,
        message: `TTL seconds must be an integer between ${WEB_TTL_SECONDS_MIN} and ${WEB_TTL_SECONDS_MAX}.`
      };
    }

    if (hasCustomTtl) {
      if (
        typeof input.customTtl !== 'number' ||
        !Number.isFinite(input.customTtl) ||
        input.customTtl < WEB_TTL_HOURS_MIN ||
        input.customTtl > WEB_TTL_HOURS_MAX
      ) {
        return {
          ok: false,
          message: `TTL must be between ${WEB_TTL_HOURS_MIN} and ${WEB_TTL_HOURS_MAX} hours.`
        };
      }
      if (Math.abs(input.ttlSeconds - input.customTtl * 3600) > 30) {
        return {
          ok: false,
          message: 'Conflicting ttlSeconds and customTtl values provided.'
        };
      }
    }

    return {
      ok: true,
      expSeconds: input.ttlSeconds,
      ttlHours: input.ttlSeconds / 3600
    };
  }

  if (hasCustomTtl) {
    if (
      typeof input.customTtl !== 'number' ||
      !Number.isFinite(input.customTtl) ||
      input.customTtl < WEB_TTL_HOURS_MIN ||
      input.customTtl > WEB_TTL_HOURS_MAX
    ) {
      return {
        ok: false,
        message: `TTL must be between ${WEB_TTL_HOURS_MIN} and ${WEB_TTL_HOURS_MAX} hours.`
      };
    }
    return {
      ok: true,
      expSeconds: Math.floor(input.customTtl * 3600),
      ttlHours: input.customTtl
    };
  }

  // Default 15 minutes (900 seconds)
  return { ok: true, expSeconds: 900, ttlHours: 0.25 };
}

/**
 * Maps AI-generated integer minutes (3–10080) to exact Dashboard TTL state without lossy float rounding.
 */
export function aiMinutesToWebTtlState(minutes: number): {
  ttl: TtlPreset;
  customTtlHours: number;
  customTtlSeconds: number | null;
} {
  const expSeconds = minutesToTtlSeconds(minutes);
  for (const [preset, presetMins] of Object.entries(PRESET_TTL_MINUTES)) {
    if (minutes === presetMins) {
      return {
        ttl: preset as Exclude<TtlPreset, 'custom'>,
        customTtlHours: PRESET_TTL_HOURS[preset as Exclude<TtlPreset, 'custom'>],
        customTtlSeconds: null
      };
    }
  }
  return {
    ttl: 'custom',
    customTtlHours: expSeconds / 3600,
    customTtlSeconds: expSeconds
  };
}

/**
 * Resolves the Dashboard form's current TTL into exact integer minutes for AutoFill context.
 */
export function resolveFormTtlMinutes(input: {
  ttl: TtlPreset | string;
  customTtl: number;
  customTtlSeconds: number | null;
}): number {
  if (input.ttl !== 'custom' && input.ttl in PRESET_TTL_MINUTES) {
    return PRESET_TTL_MINUTES[input.ttl as Exclude<TtlPreset, 'custom'>];
  }
  if (typeof input.customTtlSeconds === 'number' && Number.isFinite(input.customTtlSeconds)) {
    return Math.min(WEB_TTL_MINUTES_MAX, Math.max(WEB_TTL_MINUTES_MIN, Math.round(input.customTtlSeconds / 60)));
  }
  const mins = Math.round((Number(input.customTtl) || 0.25) * 60);
  return Math.min(WEB_TTL_MINUTES_MAX, Math.max(WEB_TTL_MINUTES_MIN, mins));
}

/**
 * Builds the Web `/api/tokens/create` TTL payload from Dashboard form state.
 * Preserves canonical `ttlSeconds` for presets and AI-applied minutes, while retaining
 * `customTtl` hours for manual hour edits and legacy compatibility.
 */
export function buildWebTtlCreatePayload(input: {
  ttl: TtlPreset | string;
  customTtl: number;
  customTtlSeconds: number | null;
}): { customTtl: number; ttlSeconds?: number } {
  if (input.ttl !== 'custom' && input.ttl in PRESET_TTL_MINUTES) {
    const mins = PRESET_TTL_MINUTES[input.ttl as Exclude<TtlPreset, 'custom'>];
    return {
      customTtl: PRESET_TTL_HOURS[input.ttl as Exclude<TtlPreset, 'custom'>],
      ttlSeconds: mins * 60
    };
  }
  if (typeof input.customTtlSeconds === 'number' && Number.isInteger(input.customTtlSeconds)) {
    return {
      customTtl: input.customTtlSeconds / 3600,
      ttlSeconds: input.customTtlSeconds
    };
  }
  return { customTtl: input.customTtl };
}

export type W1CoordSource = 'edge_header' | 'colo_dict' | 'unknown' | 'missing';

export function isValidNonZeroCoord(coord: unknown): coord is [number, number] {
  if (!Array.isArray(coord) || coord.length !== 2) return false;
  const [lng, lat] = coord;
  if (typeof lng !== 'number' || typeof lat !== 'number') return false;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  if (lng === 0 && lat === 0) return false;
  return lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

/**
 * Strictly parses a `"lng,lat"` header string, rejecting empty components like `",30"`
 * or `"120,"` (which `Number("")` would otherwise coerce to 0), `'0,0'`, `'unknown'`,
 * and out-of-range values.
 */
export function parseCoordHeader(rawHeader: string | null | undefined): [number, number] | null {
  const trimmed = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  if (!trimmed || trimmed.toLowerCase() === 'unknown' || trimmed === '0,0') {
    return null;
  }
  const rawParts = trimmed.split(',');
  if (rawParts.length !== 2) return null;
  const p0 = rawParts[0].trim();
  const p1 = rawParts[1].trim();
  if (!p0 || !p1) return null;
  const parsed: [number, number] = [Number(p0), Number(p1)];
  return isValidNonZeroCoord(parsed) ? parsed : null;
}

/**
 * Parses `x-panic-w1` header safely without treating `'0,0'` / `'unknown'` / `',30'` as Null Island
 * and without fabricating a fallback PoP when coordinates are missing or unknown.
 */
export function resolveTelemetryW1(
  rawHeader: string | null | undefined,
  colo: string | null | undefined
): { w1: [number, number] | null; w1Source: W1CoordSource } {
  const trimmed = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  const parsedHeader = parseCoordHeader(trimmed);
  if (parsedHeader) {
    return { w1: parsedHeader, w1Source: 'edge_header' };
  }

  const normalizedColo = typeof colo === 'string' ? colo.trim().toUpperCase() : '';
  if (normalizedColo && normalizedColo in EDGE_TOPOLOGY) {
    const dictCoords = EDGE_TOPOLOGY[normalizedColo];
    return { w1: [dictCoords.lng, dictCoords.lat], w1Source: 'colo_dict' };
  }

  return {
    w1: null,
    w1Source: trimmed ? 'unknown' : 'missing'
  };
}

export interface LgpaBaselineState {
  t1: number | null;
  w2: [number, number] | null;
  w2Colo: string | null;
  w2Dist: number | null;
}

/**
 * Evaluates LGPA spatial arbitration with explicit W1/W3 coordinate validation
 * BEFORE Hysteresis checks, resetting stale baseline refs whenever coordinates are invalid.
 */
export function computeLgpaTelemetryStep(params: {
  t1OneWayMs: number;
  t3OneWayMs: number;
  w1: [number, number] | null | undefined;
  w3: [number, number] | null | undefined;
  reportedColo: string | null | undefined;
  isFirst: boolean;
  baseline: LgpaBaselineState;
}): {
  w2: [number, number] | null;
  w2Colo: string;
  w2Distance: number;
  alpha: number;
  isHysteresisTriggered: boolean;
  t1DeltaPercent: number;
  t1DeltaSign: '+' | '-';
  skippedReason: 'invalid_coordinates' | null;
  nextBaseline: LgpaBaselineState;
} {
  const T1 = (params.t1OneWayMs ?? 0) * 2;
  const T3 = (params.t3OneWayMs ?? 0) * 2;
  const reportedColo = params.reportedColo || 'UNKNOWN';

  let alpha = T3 > 0 ? T1 / (T1 + T3) : 0.05;
  alpha = Math.max(0.02, Math.min(0.98, alpha));

  // Verify BOTH W1 and W3 are valid finite non-zero coordinates BEFORE checking Hysteresis
  if (!isValidNonZeroCoord(params.w1) || !isValidNonZeroCoord(params.w3)) {
    return {
      w2: null,
      w2Colo: reportedColo,
      w2Distance: 0,
      alpha,
      isHysteresisTriggered: false,
      t1DeltaPercent: 0,
      t1DeltaSign: '+',
      skippedReason: 'invalid_coordinates',
      nextBaseline: {
        t1: null,
        w2: null,
        w2Colo: null,
        w2Dist: null
      }
    };
  }

  let minDistance = 0;
  let isHysteresisTriggered = false;
  let t1DeltaPercent = 0;
  let t1DeltaSign: '+' | '-' = '+';

  if (!params.isFirst && params.baseline.t1 !== null && params.baseline.w2) {
    const delta = T1 - params.baseline.t1;
    t1DeltaPercent = Math.abs(delta / Math.max(1, params.baseline.t1)) * 100;
    t1DeltaSign = delta >= 0 ? '+' : '-';
    if (t1DeltaPercent < 40) {
      isHysteresisTriggered = true;
    }
  }

  if (isHysteresisTriggered && params.baseline.w2) {
    return {
      w2: params.baseline.w2,
      w2Colo: params.baseline.w2Colo || 'UNKNOWN',
      w2Distance: params.baseline.w2Dist || 0,
      alpha,
      isHysteresisTriggered: true,
      t1DeltaPercent,
      t1DeltaSign,
      skippedReason: null,
      nextBaseline: params.baseline
    };
  }

  const [w2Lng, w2Lat] = interpolateGreatCircle(
    params.w1[1],
    params.w1[0],
    params.w3[1],
    params.w3[0],
    alpha
  );
  const w2: [number, number] = [w2Lng, w2Lat];
  const result = findBestColo(w2Lat, w2Lng, params.w1[1], params.w1[0], params.w3[1], params.w3[0]);
  minDistance = result.distance;

  return {
    w2,
    w2Colo: result.name,
    w2Distance: minDistance,
    alpha,
    isHysteresisTriggered: false,
    t1DeltaPercent,
    t1DeltaSign,
    skippedReason: null,
    nextBaseline: {
      t1: T1,
      w2,
      w2Colo: result.name,
      w2Dist: minDistance
    }
  };
}

/**
 * Canonical ChaosLog.injectedFault & X-Chaos-Executed-Fault execution outcome constants.
 *
 * Semantics contract:
 * - `NON_INJECTION_LOG_FAULTS`: token lifecycle, fail-open passthrough, natural upstream
 *   transport failures, and active-scope zero-fault runs. Excluded from `faultCounts`,
 *   `totalInjections`, and `todayInjections`.
 * - `LATENCY_FAMILY_EXECUTED_FAULTS`: the complete set of active-scope outcomes produced
 *   by the `fault="latency"` traffic-degradation policy family (including `NO_FAULT_TRIGGERED`
 *   and `UPSTREAM_ERROR`, since synthetic 502/504/429/444 policies short-circuit before upstream
 *   forwarding). Used for `?fault=latency` audit log queries.
 */
export const EXECUTED_FAULT_MUTATION_PREFIX = 'MUTATION:';

export const NON_INJECTION_LOG_FAULTS = new Set<string>([
  'TOKEN_MINTED',
  'TOKEN_REVOKED',
  'PASSTHROUGH',
  'FAIL_OPEN',
  'PASSTHROUGH_UPSTREAM_ERROR',
  'UPSTREAM_ERROR',
  'NO_FAULT_TRIGGERED',
]);

export const LATENCY_FAMILY_EXECUTED_FAULTS = [
  'latency',
  'DROP_444',
  'MUTATION:Empty Shell',
  'MUTATION:Unexpected EOF',
  'MUTATION:Type Poisoning',
  'NO_FAULT_TRIGGERED',
  'UPSTREAM_ERROR',
] as const;

export const PASSTHROUGH_FAMILY_LOG_FAULTS = [
  'PASSTHROUGH',
  'FAIL_OPEN',
  'PASSTHROUGH_UPSTREAM_ERROR',
] as const;

export const SHORT_CIRCUIT_EXECUTED_FAULTS = new Set<string>([
  '502',
  '504',
  '429',
  '444',
  'DROP_444',
]);

export interface PostMortemCounters {
  fastFailCount: number;
  mutilationCount: number;
  failOpenCount: number;
  t1Sum: number;
  t1Count: number;
  t3Sum: number;
  t3Count: number;
  totalRttSum: number;
  totalRttCount: number;
  packetDropCount: number;
  totalRequests: number;
  sentCount: number;
  receivedCount: number;
}

export interface WebRunOutcomeTelemetry {
  executedFault?: string | null;
  t1?: number;
  t3?: number;
  totalLatency?: number;
}

/**
 * Updates Web RUN Post-Mortem counters strictly from the Gateway-owned
 * `X-Chaos-Executed-Fault` header (`executedFault`) rather than inferring
 * chaos faults from HTTP 502/504/429/444 status codes or response body keywords.
 */
export function applyWebRunOutcomeToPostMortem(
  prev: PostMortemCounters,
  data: WebRunOutcomeTelemetry
): PostMortemCounters {
  const next: PostMortemCounters = { ...prev };
  next.totalRequests++;
  next.receivedCount++;

  const outcome = typeof data.executedFault === 'string' ? data.executedFault : null;

  if (outcome === '502' || outcome === '504' || outcome === '429') {
    next.fastFailCount++;
  }

  if (outcome === 'PASSTHROUGH' || outcome === 'PASSTHROUGH_UPSTREAM_ERROR' || outcome === 'FAIL_OPEN') {
    next.failOpenCount++;
  }

  if (outcome === 'DROP_444' || outcome === '444') {
    next.packetDropCount++;
  }

  if (outcome !== null && outcome.startsWith(EXECUTED_FAULT_MUTATION_PREFIX)) {
    next.mutilationCount++;
  }

  if (data.t1 !== undefined) {
    next.t1Sum += data.t1 * 2;
    next.t1Count++;
  }

  if ((data.t3 ?? 0) > 0 && (!outcome || !SHORT_CIRCUIT_EXECUTED_FAULTS.has(outcome))) {
    next.t3Sum += (data.t3 ?? 0) * 2;
    next.t3Count++;
  }

  if (data.totalLatency !== undefined) {
    next.totalRttSum += data.totalLatency;
    next.totalRttCount++;
  }

  return next;
}

/**
 * Maps a fault code to its canonical UI display label.
 */
export function formatFaultDisplayName(fault: string | null | undefined): string {
  switch (fault) {
    case '502':
      return '502 Bad Gateway';
    case '504':
      return '504 Gateway Timeout';
    case '429':
      return '429 Rate Limit';
    case '444':
      return '444 No Response';
    case 'latency':
      return 'Traffic Degradation';
    default:
      return fault ? `HTTP ${fault}` : 'Unknown';
  }
}

/**
 * Samples a simulated latency point (or `-1` for a probabilistic 444 drop) using the
 * exact same probability distributions implemented in the Data Plane Gateway.
 */
export function sampleSimulatedLatencyMs(
  baseLat: number,
  jit: number,
  dist: string,
  dropRate: number,
  randFn: () => number = Math.random
): number {
  if (dropRate > 0 && randFn() < dropRate / 100) {
    return -1;
  }
  let val = baseLat;
  if (jit > 0) {
    if (dist === 'Uniform') {
      val = baseLat + (randFn() * 2 - 1) * jit;
    } else if (dist === 'Normal') {
      let u = 0;
      let v = 0;
      while (u === 0) u = randFn();
      while (v === 0) v = randFn();
      const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
      let num = z / 10.0 + 0.5;
      if (num > 1 || num < 0) num = 0.5;
      val = baseLat + (num * 2 - 1) * jit;
    } else if (dist === 'Spikes') {
      val = randFn() < 0.05 ? baseLat + jit : baseLat;
    }
  }
  return Math.max(0, Math.round(val));
}

export interface TokenPreviewDocument {
  mode: 'preview' | 'decoded';
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

/**
 * Builds an honest, schema-accurate JWT preview matching `buildChaosJwtClaims()`
 * without fabricated claims or fake signatures.
 */
export function buildTokenPreviewPayload(params: {
  targetHost: string;
  scope: string;
  fault: string;
  latency: number;
  jitter: number;
  distribution: string;
  packetLoss: number | string;
  mutilationStrategy: string;
  ttlSeconds: number;
}): TokenPreviewDocument {
  const isLatency = params.fault === 'latency';
  return {
    mode: 'preview',
    header: {
      alg: 'HS256',
      typ: 'JWT'
    },
    payload: {
      tokenId: '<assigned-on-mint>',
      source: 'WEB_DASHBOARD',
      targetHost: params.targetHost || '<pending-target-host>',
      scope: params.scope,
      fault: params.fault || '<unset>',
      latency: isLatency ? params.latency : 0,
      jitter: isLatency ? params.jitter : 0,
      distribution: isLatency ? params.distribution : DEFAULT_DISTRIBUTION,
      packetLoss: isLatency ? (Number(params.packetLoss) || 0) : 0,
      mutilationStrategy: isLatency ? params.mutilationStrategy : 'None',
      ttlHours: Number((params.ttlSeconds / 3600).toFixed(4)),
      userId: '<authenticated-user-id>',
      jwtSalt: '<account-jwt-salt>',
      issuedWithSalt: '<account-jwt-salt>',
      w3: '<resolved-on-mint>',
      iat: '<mint-unix-seconds>',
      exp: `<iat + ${params.ttlSeconds}s>`
    },
    signature: '<HS256-signature-generated-server-side>'
  };
}

/**
 * Decodes an actual minted JWT (base64url header + payload) for read-only inspection
 * in the Dashboard preview card.
 */
export function decodeJwtForPreview(jwt: string): TokenPreviewDocument | null {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const decodePart = (segment: string) => {
      const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
      const decoded = typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
      return JSON.parse(decoded) as Record<string, unknown>;
    };
    return {
      mode: 'decoded',
      header: decodePart(parts[0]),
      payload: decodePart(parts[1]),
      signature: `${parts[2].slice(0, 12)}... (HS256 server-signed)`
    };
  } catch {
    return null;
  }
}
