import { DEFAULT_JITTER_MS, LATENCY_MAX_MS, LATENCY_MIN_MS } from '@/lib/chaosParams';

// Match the complete request. Free-form or compound instructions still go to the model.
const englishLatencyEdit = /^(?:please\s+)?set (?:the )?base latency to (\d+)\s*ms\s*(?:,?\s+and|,)\s*(?:set )?(?:the )?packet loss to (\d+)\s*%[.!]?(?:\s+keep (?:the )?other compatible settings[.!]?)?$/i;
const chineseLatencyEdit = /^(?:请\s*)?(?:将|把)?\s*基础延迟\s*(?:设为|设置为|改为)\s*(\d+)\s*(?:ms|毫秒)\s*[，,]\s*(?:将|把)?\s*丢包率\s*(?:设为|设置为|改为)\s*(\d+)\s*[%％](?:[，,。]\s*保留其他兼容设置)?[。！.]?$/i;
const englishLossEdit = /^(?:please\s+)?set (?:the )?packet loss to (\d+)\s*%[.!]?$/i;
const chineseLossEdit = /^(?:请\s*)?(?:将|把)?\s*丢包率\s*(?:设为|设置为|改为)\s*(\d+)\s*[%％][。！.]?$/;

export function getExplicitTrafficEdit(instruction: string, currentFormState: unknown) {
  const text = instruction.trim();
  const latencyEdit = englishLatencyEdit.exec(text) ?? chineseLatencyEdit.exec(text);
  const requestedLoss = latencyEdit?.[2] ?? englishLossEdit.exec(text)?.[1] ?? chineseLossEdit.exec(text)?.[1];
  if (requestedLoss === undefined || !currentFormState || typeof currentFormState !== 'object' || Array.isArray(currentFormState)) return null;

  const current = currentFormState as Record<string, unknown>;
  const isLatency = current.faultType === 'latency';
  const baseLatency = latencyEdit ? Number(latencyEdit[1]) : isLatency ? current.baseLatency : null;
  const jitter = isLatency ? current.jitter : null;
  const requiresJitterChange = !!latencyEdit && typeof baseLatency === 'number' && baseLatency >= LATENCY_MIN_MS &&
    baseLatency <= LATENCY_MAX_MS && typeof jitter === 'number' && jitter > baseLatency;
  return {
    data: {
      targetHostname: current.targetHostname,
      scope: current.scope,
      tokenTtlMinutes: current.tokenTtlMinutes,
      tokenTtl: current.tokenTtl,
      faultType: 'latency',
      distribution: isLatency ? current.distribution : null,
      baseLatency,
      jitter: jitter ?? DEFAULT_JITTER_MS,
      packetLoss: Number(requestedLoss),
      mutilationStrategy: isLatency ? current.mutilationStrategy : 'None',
    },
    requiresJitterChange,
  };
}
