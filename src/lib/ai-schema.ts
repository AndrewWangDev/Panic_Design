import { z } from 'zod';
import { getWhatIfScenario, INVALID_WHAT_IF_RESULT } from '@/lib/what-if-scenario';
import {
  DEFAULT_JITTER_MS,
  DEFAULT_LATENCY_MS,
  JITTER_MAX_MS,
  JITTER_MIN_MS,
  LATENCY_MAX_MS,
  LATENCY_MIN_MS,
  PACKET_LOSS_MAX,
  PACKET_LOSS_MIN,
  WEB_TTL_MINUTES_MAX,
  WEB_TTL_MINUTES_MIN,
} from '@/lib/chaosParams';

/**
 * Zod runtime schemas and validation guards for Cloudflare Workers AI outputs.
 * Protects frontend state against LLM hallucinations, schema drift, and boundary violations.
 */

const GeoCoordinateSchema = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90)
]);

export const AIOpsMapDataSchema = z.object({
  T1: z.number().finite().min(0).default(0),
  T2: z.number().finite().min(0).default(0),
  T3: z.number().finite().min(0).default(0),
  W1: GeoCoordinateSchema.nullable().default(null),
  W2: GeoCoordinateSchema.nullable().default(null),
  W3: GeoCoordinateSchema.nullable().default(null),
  w2_colo: z.string().default(''),
  flag_1: z.boolean().default(false),
  flag_2: z.boolean().default(false),
  flag_route_1: z.boolean().default(false),
  flag_route_2: z.boolean().default(false),
  W1_label: z.string().default(''),
  W2_label: z.string().default(''),
  W3_label: z.string().default('')
});

export const AIOpsInfluenceItemSchema = z.object({
  object: z.string().default('Service Impact'),
  severity: z.string().trim().pipe(z.enum(['🔴', '🟡'])).catch('🟡').default('🔴'),
  content: z.string().default('')
});

export const AIOpsInsightSchema = z.object({
  sloBudgetImpact: z.string().default(''),
  w1Colo: z.string().default(''),
  w2Colo: z.string().default(''),
  w3Ip: z.string().default(''),
  packetLoss: z.string().default(''),
  influence: z.array(AIOpsInfluenceItemSchema).default([]),
  secondaryRisks: z.string().default(''),
  suggestion: z.string().default('')
});

export const AIOpsResponseSchema = z.object({
  error_code: z.enum(['INCOMPLETE_PARAM', 'SECURITY_VIOLATION', 'OUT_OF_SCOPE']).nullable().default(null),
  error_message: z.string().nullable().default(null),
  warning_code: z.enum(['LOGICAL_CONFLICT', 'CORRECTION_WARNING']).nullable().default(null),
  warning_message: z.string().nullable().default(null),
  map_data: AIOpsMapDataSchema.nullable().default(null),
  insight: AIOpsInsightSchema.nullable().default(null)
});

export type AIOpsResponse = z.infer<typeof AIOpsResponseSchema>;

// Keep the wire shape while preserving omissions until the RUN fallback is applied.
const AIOpsModelSchema = AIOpsResponseSchema.extend({
  map_data: AIOpsMapDataSchema.extend({
    T1: z.number().finite().nonnegative().nullable().optional(),
    T2: z.number().finite().nonnegative().nullable().optional(),
    T3: z.number().finite().nonnegative().nullable().optional(),
  }).nullable().default(null),
});
const nonnegative = z.number().finite().nonnegative().optional().catch(undefined);
const WhatIfBaselineTimingsSchema = z.object({
  t1_rtt: nonnegative,
  t2: nonnegative,
  t3_rtt: nonnegative,
});

export const AutoFillDataSchema = z.object({
  targetHostname: z.string().default(''),
  scope: z.enum(['Global', 'Cloud ASNs', 'Cellular', 'Cross-Region', 'Bots Only']).default('Global'),
  tokenTtlMinutes: z.number().int().min(WEB_TTL_MINUTES_MIN).max(WEB_TTL_MINUTES_MAX).optional(),
  tokenTtl: z.number().int().min(WEB_TTL_MINUTES_MIN).max(WEB_TTL_MINUTES_MAX).optional(),
  faultType: z.enum(['latency', '502', '504', '429', '444']).default('latency'),
  distribution: z.enum(['Uniform', 'Normal', 'Spikes']).nullable().default(null),
  baseLatency: z.number().int().min(LATENCY_MIN_MS).max(LATENCY_MAX_MS).nullable().default(null),
  jitter: z.number().int().min(JITTER_MIN_MS).max(JITTER_MAX_MS).nullable().default(null),
  packetLoss: z.number().int().min(PACKET_LOSS_MIN).max(PACKET_LOSS_MAX).nullable().default(null),
  mutilationStrategy: z.enum(['None', 'Unexpected EOF', 'Type Poisoning', 'Empty Shell']).default('None')
}).superRefine((val, ctx) => {
  if (val.tokenTtlMinutes !== undefined && val.tokenTtl !== undefined && val.tokenTtlMinutes !== val.tokenTtl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['tokenTtlMinutes'],
      message: `Conflicting tokenTtlMinutes (${val.tokenTtlMinutes}) and legacy tokenTtl (${val.tokenTtl}).`
    });
  }

  if (val.faultType === 'latency') {
    const effLatency = val.baseLatency ?? DEFAULT_LATENCY_MS;
    const effJitter = val.jitter ?? DEFAULT_JITTER_MS;
    if (effJitter > effLatency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jitter'],
        message: `Effective jitter (${effJitter}ms) cannot exceed effective base latency (${effLatency}ms).`
      });
    }
    return;
  }

  if (
    val.distribution !== null ||
    val.baseLatency !== null ||
    val.jitter !== null ||
    val.packetLoss !== null ||
    val.mutilationStrategy !== 'None'
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['faultType'],
      message: 'Non-latency fault types require null traffic degradation fields and mutilationStrategy="None".'
    });
  }
}).transform((val) => {
  const canonicalMinutes = val.tokenTtlMinutes ?? val.tokenTtl ?? 60;
  return {
    ...val,
    tokenTtlMinutes: canonicalMinutes,
    tokenTtl: canonicalMinutes
  };
});

export const AutoFillResponseSchema = z.object({
  status: z.enum(['success', 'warning', 'error']).default('success'),
  conflict_reason: z.string().nullable().default(null),
  resolution: z.string().nullable().default(null),
  error_message: z.string().nullable().default(null),
  data: AutoFillDataSchema.nullable().default(null)
}).superRefine((val, ctx) => {
  if (val.status === 'error' && val.data !== null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['data'],
      message: 'Error AutoFill responses must return data: null.'
    });
  }
});

export type AutoFillResponse = z.infer<typeof AutoFillResponseSchema>;

/**
 * Validates and sanitizes AIOps Engine LLM outputs.
 */
function invalidWhatIfResult(): AIOpsResponse {
  return {
    error_code: 'OUT_OF_SCOPE',
    error_message: INVALID_WHAT_IF_RESULT,
    warning_code: null,
    warning_message: null,
    map_data: null,
    insight: null
  };
}

export function validateAIOpsResponse(raw: unknown, context?: {
  instruction: string;
  locale: 'en' | 'zh-CN';
  baseline: unknown;
}): AIOpsResponse {
  const parsed = AIOpsModelSchema.safeParse(raw);
  if (!parsed.success) return invalidWhatIfResult();
  const result = parsed.data;
  if (result.error_code) {
    return { ...result, warning_code: null, warning_message: null, map_data: null, insight: null };
  }

  const insight = result.insight;
  const hasAnalysis = !!(insight && (insight.sloBudgetImpact.trim() || insight.secondaryRisks.trim() ||
    insight.suggestion.trim() || insight.influence.some(item => item.content.trim())));
  const map = result.map_data;
  if (!map || !([map.T1, map.T2, map.T3, map.W1, map.W2, map.W3].some(value => value != null) ||
      map.flag_1 || map.flag_2 || map.flag_route_1 || map.flag_route_2)) {
    return hasAnalysis || (result.warning_code && result.warning_message?.trim())
      ? { ...result, map_data: null } : invalidWhatIfResult();
  }
  // Legacy callers still receive numeric timings. In the forecast renderer the flags, not
  // the numeric placeholder for an unknown timing, determine whether a path is blocked.
  const baseline = WhatIfBaselineTimingsSchema.safeParse(context?.baseline);
  const timings = baseline.success ? baseline.data : undefined;
  const scenario = context && getWhatIfScenario(context.instruction, timings?.t2);
  const httpFault = scenario?.httpFault;
  const probability = scenario?.packetLoss;
  const lossHit = scenario?.lossHit || probability === 100;
  const forwardsWithLossPolicy = probability !== undefined && !lossHit;
  const blocked1 = map.flag_1 || map.flag_route_1;
  const blocked2 = !!httpFault || (!blocked1 && (lossHit ||
    (!forwardsWithLossPolicy && (map.flag_2 || map.flag_route_2))));

  if (context && ((blocked1 && (blocked2 || (map.T1 ?? 0) > 0)) ||
      (blocked2 && !httpFault && !lossHit && (map.T3 ?? 0) > 0))) {
    return invalidWhatIfResult();
  }

  const correction = !!(httpFault && scenario.correction);
  const correctionMessage = context?.locale === 'zh-CN'
    ? `HTTP ${httpFault} 会提前结束请求。推演保留该状态码，忽略流量降级和响应正文变异。`
    : `HTTP ${httpFault} ends the request early. This scenario keeps the status and skips traffic degradation and response mutation.`;
  const preserveSegmentRtts = !!(context && timings && (result.warning_code === 'LOGICAL_CONFLICT' ||
    (scenario && (httpFault || scenario.t2 !== undefined || probability !== undefined) &&
      !/\b(?:W[123]|ingress|upstream|route|backbone|link|relocate|move)\b|入口|源站|上游|链路|路由|迁移|移到/i.test(context.instruction))));

  return {
    ...result,
    warning_code: correction ? 'CORRECTION_WARNING' : result.warning_code,
    warning_message: correction ? correctionMessage : result.warning_message,
    map_data: {
      ...map,
      T1: blocked1 ? 0 : (preserveSegmentRtts ? timings?.t1_rtt : map.T1 ?? timings?.t1_rtt) ?? 0,
      T2: httpFault || lossHit || blocked1 ? 0 : scenario?.t2 ?? map.T2 ?? timings?.t2 ?? 0,
      T3: blocked1 || blocked2 ? 0 : (preserveSegmentRtts ? timings?.t3_rtt
        : (forwardsWithLossPolicy && map.T3 === 0 ? undefined : map.T3) ?? timings?.t3_rtt) ?? 0,
      flag_1: blocked1,
      flag_route_1: blocked1,
      flag_2: blocked2,
      flag_route_2: blocked2,
      W2_label: scenario?.httpLabel ?? (lossHit ? 'Packet Loss' : forwardsWithLossPolicy && map.flag_2 ? '' : map.W2_label),
    },
    insight: insight && {
      ...insight,
      packetLoss: httpFault ? '' : probability === undefined ? insight.packetLoss : `${probability}%`,
    },
  };
}

/**
 * Validates and sanitizes AutoFill Engine LLM outputs.
 */
export function validateAutoFillResponse(raw: unknown): AutoFillResponse {
  const result = AutoFillResponseSchema.safeParse(raw);
  if (result.success) {
    return result.data;
  }
  console.warn('[AI Schema Guard] AutoFill response failed schema validation:', result.error.format());
  return {
    status: 'error',
    conflict_reason: null,
    resolution: null,
    error_message: 'The generated parameters violated strict runtime schema boundaries.',
    data: null
  };
}
