import { expect, it } from 'vitest';
import { describeAiFormChanges, resolveAiFormSuggestion, type AiFormState } from '../src/app/dashboard/ai-form';
import { translate } from '../src/lib/i18n';

const current: AiFormState = {
  targetHostname: 'api.example.com',
  scope: 'Global',
  tokenTtlMinutes: 60,
  faultType: 'latency',
  distribution: 'Normal',
  baseLatency: 250,
  jitter: 25,
  packetLoss: '5',
  mutilationStrategy: 'Unexpected EOF',
};

it('previews the values applied to an existing form, keeping equivalent values out of the diff', () => {
  const proposed = resolveAiFormSuggestion(current, {
    ...current, faultType: 'latency', baseLatency: 200, packetLoss: 5, tokenTtlMinutes: 15,
  });
  const changes = describeAiFormChanges(current, proposed, (key, values) => translate('zh-CN', key, values));
  expect(proposed).toEqual({ ...current, baseLatency: 200, packetLoss: 5, tokenTtlMinutes: 15 });
  expect(changes).toEqual([
    { label: 'Token TTL', previous: '60 分钟', value: '15 分钟' },
    { label: 'Base Latency', previous: '250 ms', value: '200 ms' },
  ]);
});

it('shows latency-only fields becoming inactive when switching to a fixed HTTP fault', () => {
  const proposed = resolveAiFormSuggestion(current, { faultType: '502' });
  expect(proposed).toMatchObject({
    ...current, faultType: '502', distribution: 'Uniform', baseLatency: 0, jitter: 0, packetLoss: 0,
    mutilationStrategy: 'None',
  });
  const changes = describeAiFormChanges(current, proposed, (key, values) => translate('en', key, values));
  expect(changes.map(({ label, value }) => [label, value])).toEqual([
    ['Fault mode', '502 Bad Gateway'],
    ['Distribution', '—'],
    ['Base Latency', '—'],
    ['Network Jitter', '—'],
    ['Packet Loss', '—'],
    ['Payload Mutilation Strategy', '—'],
  ]);
});
