import type { AIOpsResponse } from './ai-schema';

const englishMove = /^(?:please\s+)?(?:move|relocate|shift|reroute)\s+(?:the\s+)?(W[123])\s+(?:to|into)\s+([\p{L}\p{N}].*)$/iu;
const chineseMove = /^(?:请\s*)?(?:将|把)\s*(W[123])\s*(?:移(?:动)?|迁(?:移)?|切换|重路由)\s*(?:到|至)\s*([\p{L}\p{N}].*)$/iu;
const ambiguousDestination = /\b(?:or|unless|without|but|except|not)\b|或者|除非|但是|保持不变|不要|不迁移|不移动/iu;

export function getWhatIfRelocations(instruction: string): ReadonlySet<string> {
  const nodes = new Set<string>();
  for (const clause of instruction.split(/[\r\n.!?;。！？；]/u)) {
    const command = clause.trim();
    const match = englishMove.exec(command) ?? chineseMove.exec(command);
    if (match && !ambiguousDestination.test(match[2])) nodes.add(match[1].toUpperCase());
  }
  return nodes;
}

export function preserveWhatIfRunCoordinates(result: AIOpsResponse, allowedNodes: ReadonlySet<string>): AIOpsResponse {
  if (!result.map_data) return result;

  const allowRelocation = !result.error_code && result.warning_code !== 'LOGICAL_CONFLICT';
  const map = result.map_data;
  const W1 = allowRelocation && allowedNodes.has('W1') ? map.W1 : null;
  const W2 = allowRelocation && allowedNodes.has('W2') ? map.W2 : null;
  const W3 = allowRelocation && allowedNodes.has('W3') ? map.W3 : null;

  return {
    ...result,
    map_data: { ...map, W1, W2, W3, w2_colo: W2 ? map.w2_colo : '' },
    insight: result.insight && {
      ...result.insight,
      w1Colo: W1 ? result.insight.w1Colo : '',
      w2Colo: W2 ? result.insight.w2Colo : '',
      w3Ip: W3 ? result.insight.w3Ip : '',
    },
  };
}
