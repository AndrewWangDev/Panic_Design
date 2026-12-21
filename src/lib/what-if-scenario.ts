export const INVALID_WHAT_IF_JSON = 'The Engine rejected a malformed or conversational response.';
export const INVALID_WHAT_IF_RESULT = 'The Engine response failed strict schema validation guardrails.';

export function isWhatIfOutputError(message: string | null | undefined) {
  return message === INVALID_WHAT_IF_JSON || message === INVALID_WHAT_IF_RESULT;
}

type HttpFault = '429' | '444' | '502' | '504';

const httpLabels: Record<HttpFault, string> = {
  '429': '429 Too Many Requests',
  '444': 'Loss Signal (444)',
  '502': '502 Bad Gateway',
  '504': '504 Gateway Timeout',
};

function getDirectHttpFault(instruction: string): HttpFault | undefined {
  const direct = instruction.match(/^\s*(?:HTTP\s*)?(429|444|502|504)\s*[.!。]?\s*$/i)
    ?? instruction.match(/(?:^|[.!;。；]\s*|,\s*|，\s*)(?:return|inject|set|simulate)\s+(?:HTTP\s*)?(429|444|502|504)\b/i)
    ?? instruction.match(/(?:^|[。；，]\s*)(?:返回|注入|模拟|切换到|设置为)\s*(?:HTTP\s*)?(429|444|502|504)\b/i);
  return direct?.[1] as HttpFault | undefined;
}

export function getWhatIfScenario(instruction: string, baselineT2: number | undefined) {
  const httpFault = getDirectHttpFault(instruction);
  if (httpFault) {
    const correction = /\b(?:with|and (?:also )?(?:apply|add|set))\b[^.!;]*(?:\d+\s*(?:ms|%)|unexpected EOF|type poisoning|empty shell)\b|(?:并|同时)(?:对响应)?(?:应用|设置|增加)[^。；]*(?:延迟|抖动|丢包|分布|空壳|类型污染|提前断流)/i.test(instruction);
    return { httpFault, httpLabel: httpLabels[httpFault], correction };
  }

  const added = instruction.match(/^\s*(?:please\s+)?increase (?:the )?(?:gateway|edge) (?:execution )?latency by\s+(\d+)\s*ms\b/i)
    ?? instruction.match(/^\s*(?:please\s+)?add\s+(\d+)\s*ms(?:\s+(?:of|to (?:the )?)\s*(?:gateway|edge)(?: execution)? latency\b|\s*[.!]?$)/i)
    ?? instruction.match(/^\s*(?:在\s*)?(?:网关|边缘)(?:执行)?(?:延迟)?\s*(?:上\s*)?(?:额外)?增加\s*(\d+)\s*(?:ms\b|毫秒)(?:\s*延迟|\s*[。！]?$)/i);
  const absolute = instruction.match(/^\s*(?:please\s+)?(?:set|model|simulate)\s+(?:(?:the|a)\s+)?(?:gateway|edge) (?:execution )?latency (?:to|of|at)\s+(\d+)\s*ms\b/i)
    ?? instruction.match(/^\s*(?:(?:请)?(?:将|把)|模拟|设置)?\s*(?:网关|边缘)(?:执行)?延迟\s*(?:设为|设置为|为)\s*(\d+)\s*(?:ms\b|毫秒)/i);
  const t2 = added && baselineT2 !== undefined ? baselineT2 + Number(added[1])
    : absolute ? Number(absolute[1]) : undefined;
  const percentage = instruction.match(/(\d+(?:\.\d+)?)\s*%\s*(?:(?:simulated\s+)?packet loss|(?:的)?\s*(?:模拟)?丢包)/i)
    ?? instruction.match(/(?:packet loss|丢包率)\s*(?:to|of|at|设为|为|[:：])?\s*(\d+(?:\.\d+)?)\s*%/i);
  const loss = percentage ? Number(percentage[1]) : undefined;
  return {
    t2: Number.isSafeInteger(t2) ? t2 : undefined,
    packetLoss: loss !== undefined && loss <= 100 ? loss : undefined,
    // A scenario may explicitly depict a sampled loss hit even when its probability is below 100%.
    lossHit: /\b(?:assume|model|simulate|show) (?:a |the )?(?:packet )?loss hit\b|(?:假设|模拟|展示).{0,8}(?:命中丢包|丢包命中)/i.test(instruction),
  };
}
