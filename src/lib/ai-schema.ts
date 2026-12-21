import { z } from 'zod';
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
  packetLoss: z.string().default('0%'),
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
});

export type AutoFillResponse = z.infer<typeof AutoFillResponseSchema>;

/**
 * Validates and sanitizes AIOps Engine LLM outputs.
 */
export function validateAIOpsResponse(raw: unknown): AIOpsResponse {
  const result = AIOpsResponseSchema.safeParse(raw);
  if (result.success) {
    return result.data;
  }
  console.warn('[AI Schema Guard] AIOps response failed schema validation:', result.error.format());
  return {
    error_code: 'OUT_OF_SCOPE',
    error_message: 'The Engine response failed strict schema validation guardrails.',
    warning_code: null,
    warning_message: null,
    map_data: null,
    insight: null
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
