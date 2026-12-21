import { formatFaultDisplayName } from '@/lib/chaosParams';
import { localizeText, type MessageKey, type Translate } from '@/lib/i18n';

export interface AiFormState {
  targetHostname: string;
  scope: string;
  tokenTtlMinutes: number;
  faultType: 'latency' | '502' | '504' | '429' | '444' | null;
  distribution: 'Uniform' | 'Normal' | 'Spikes';
  baseLatency: number;
  jitter: number;
  packetLoss: string | number;
  mutilationStrategy: 'None' | 'Unexpected EOF' | 'Type Poisoning' | 'Empty Shell';
}

export type AiFormSuggestion = Partial<Omit<AiFormState,
  'faultType' | 'distribution' | 'baseLatency' | 'jitter' | 'packetLoss' | 'mutilationStrategy'
>> & {
  tokenTtl?: number;
  faultType?: NonNullable<AiFormState['faultType']>;
  distribution?: AiFormState['distribution'] | null;
  baseLatency?: number | null;
  jitter?: number | null;
  packetLoss?: number | null;
  mutilationStrategy?: AiFormState['mutilationStrategy'] | null;
};

export function resolveAiFormSuggestion(current: AiFormState, suggestion: AiFormSuggestion): AiFormState {
  const base = {
    ...current,
    targetHostname: suggestion.targetHostname ?? current.targetHostname,
    scope: suggestion.scope ?? current.scope,
    tokenTtlMinutes: suggestion.tokenTtlMinutes ?? suggestion.tokenTtl ?? current.tokenTtlMinutes,
  };
  if (!suggestion.faultType) return base;

  const isLatency = suggestion.faultType === 'latency';
  return {
    ...base,
    faultType: suggestion.faultType,
    distribution: isLatency ? suggestion.distribution ?? 'Uniform' : 'Uniform',
    baseLatency: isLatency ? suggestion.baseLatency ?? 50 : 0,
    jitter: isLatency ? suggestion.jitter ?? 0 : 0,
    packetLoss: isLatency ? suggestion.packetLoss ?? 0 : 0,
    mutilationStrategy: isLatency ? suggestion.mutilationStrategy ?? 'None' : 'None',
  };
}

export function describeAiFormChanges(current: AiFormState, proposed: AiFormState, t: Translate) {
  function display(state: AiFormState): Array<[MessageKey, string]> {
    const latencyEnabled = state.faultType === 'latency';
    return [
      ['Target Host', state.targetHostname || '—'],
      ['Target Scope', localizeText(t, state.scope)],
      ['Token TTL', t('{minutes} min', { minutes: state.tokenTtlMinutes })],
      ['Fault mode', state.faultType ? localizeText(t, formatFaultDisplayName(state.faultType)) : '—'],
      ['Distribution', latencyEnabled ? localizeText(t, state.distribution) : '—'],
      ['Base Latency', latencyEnabled ? `${state.baseLatency} ms` : '—'],
      ['Network Jitter', latencyEnabled ? `${state.jitter} ms` : '—'],
      ['Packet Loss', latencyEnabled ? `${state.packetLoss || 0}%` : '—'],
      ['Payload Mutilation Strategy', latencyEnabled ? localizeText(t, state.mutilationStrategy) : '—'],
    ];
  }
  const before = display(current);
  return display(proposed).flatMap(([label, value], index) => {
    const previous = before[index][1];
    return previous === value ? [] : [{ label, previous, value }];
  });
}
