import { describe, expect, it, vi } from 'vitest';
import { localizeText, translate, type Translate } from '@/lib/i18n';
import { zh } from '@/lib/i18n/messages';
import { formatFaultDisplayName } from '@/lib/chaosParams';

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

vi.mock('@/app/dashboard/dashboard.module.css', () => ({
  default: {},
}));

import { formatAuditItemToText } from '@/components/dashboard/RollingLogs';

const makeTranslator = (language: 'en' | 'zh-CN'): Translate =>
  (message, values) => translate(language, message, values);

describe('i18n message catalog and helpers', () => {
  it('keeps placeholder slots identical between English keys and Chinese translations', () => {
    const extractSlots = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

    for (const [key, value] of Object.entries(zh)) {
      expect(extractSlots(value), `Slot mismatch for "${key}"`).toEqual(extractSlots(key));
    }
  });

  it('localizes minted JWT badge, 444 modal fault name, drop count parentheses, and Turnstile errors', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    expect(tZh('MINTED (SERVER-SIGNED)')).toBe('已签发（服务端签名）');
    expect(localizeText(tZh, formatFaultDisplayName('444'))).toBe('444 无响应（丢包信号）');
    expect(localizeText(tEn, formatFaultDisplayName('444'))).toBe('444 No Response');

    expect(tEn('({count} dropped)', { count: 3 })).toBe('(3 dropped)');
    expect(tZh('({count} dropped)', { count: 3 })).toBe('（丢包 3 次）');

    const turnstileErrors = [
      'Security component unmounted',
      'Superseded by a newer security verification request',
      'Turnstile verification timeout',
      'Turnstile not mounted',
      'Turnstile challenge failed',
      'Turnstile verification expired',
    ];
    for (const err of turnstileErrors) {
      expect(localizeText(tZh, err)).not.toBe(err);
    }
  });
});

describe('RollingLogs formatAuditItemToText execution outcome fidelity', () => {
  const baseItem = {
    id: 'log-1',
    source: 'WEB_DASHBOARD',
    targetUrl: 'https://api.example.com/v1/orders',
    edgeColo: 'SJC',
    rayId: 'ray-SJC',
    executedAt: '2026-12-14T12:00:00.000Z',
  };

  it('formats all 6-tier execution outcomes accurately in English and Chinese', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    const dropLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'DROP_444',
      latencyMs: 0,
      faultPolicy: { fault: 'DROP_444', latency: 1200, jitter: 300, packetLoss: 30, mutilationStrategy: 'Unexpected EOF' },
    });
    expect(dropLine.prefixColor).toBe('#f87171');
    expect(dropLine.renderText(tEn)).toContain('Dropped (444)');
    expect(dropLine.renderText(tZh)).toContain('已丢包（444）');

    const mutationLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'MUTATION:Type Poisoning',
      latencyMs: 320,
      faultPolicy: { fault: 'MUTATION:Type Poisoning', latency: 500, jitter: 0, packetLoss: 0, mutilationStrategy: 'Type Poisoning' },
    });
    expect(mutationLine.prefixColor).toBe('#f87171');
    expect(mutationLine.renderText(tEn)).toContain('+320ms Latency [Type Poisoning]');
    expect(mutationLine.renderText(tZh)).toContain('延迟 +320 ms [类型污染]');

    const noFaultLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'NO_FAULT_TRIGGERED',
      latencyMs: 0,
      faultPolicy: { fault: 'NO_FAULT_TRIGGERED', latency: 0, jitter: 0, packetLoss: 20, mutilationStrategy: 'None' },
    });
    expect(noFaultLine.prefixColor).toBe('#10b981');
    expect(noFaultLine.renderText(tEn)).toContain('No Fault Triggered');
    expect(noFaultLine.renderText(tZh)).toContain('未触发故障');

    const upstreamErrLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'UPSTREAM_ERROR',
      latencyMs: 0,
      faultPolicy: { fault: 'UPSTREAM_ERROR', latency: 200, jitter: 0, packetLoss: 0, mutilationStrategy: 'None' },
    });
    expect(upstreamErrLine.prefixColor).toBe('#94a3b8');
    expect(upstreamErrLine.renderText(tEn)).toContain('Upstream Error (502)');
    expect(upstreamErrLine.renderText(tZh)).toContain('上游错误（502）');

    const passErrLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'PASSTHROUGH_UPSTREAM_ERROR',
      latencyMs: 0,
      faultPolicy: { fault: 'PASSTHROUGH_UPSTREAM_ERROR', latency: 0, jitter: 0, packetLoss: 0, mutilationStrategy: 'None' },
    });
    expect(passErrLine.prefixColor).toBe('#94a3b8');
    expect(passErrLine.renderText(tEn)).toContain('Passthrough (Upstream Error)');
    expect(passErrLine.renderText(tZh)).toContain('直通（上游错误）');
  });

  it('does not claim unexecuted drop or mutation on pure latency events', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    const latencyLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'latency',
      latencyMs: 410,
      faultPolicy: {
        fault: 'latency',
        latency: 1200,
        jitter: 300,
        packetLoss: 30,
        mutilationStrategy: 'Unexpected EOF',
      },
    });
    expect(latencyLine.prefixColor).toBe('#06b6d4');
    const enText = latencyLine.renderText(tEn);
    const zhText = latencyLine.renderText(tZh);
    expect(enText).toContain('+410ms Latency');
    expect(enText).not.toContain('Drop');
    expect(enText).not.toContain('Unexpected EOF');
    expect(zhText).toContain('延迟 +410 ms');
    expect(zhText).not.toContain('丢包');
    expect(zhText).not.toContain('意外 EOF');
  });
});
