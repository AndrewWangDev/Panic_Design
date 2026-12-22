import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { classifyWebProbeResponse, formatOptionalMs } from '../src/app/dashboard/webProbe';
import WorldMap, { computeWorldMapAnimationTimings } from '../src/components/WorldMap';
import { LanguageProvider } from '../src/components/LanguageProvider';

const mockAuth = vi.fn();
const mockUserFindFirst = vi.fn();
const mockAiRun = vi.fn();
const mockCheckQuota = vi.fn();
const mockRefundQuota = vi.fn();

vi.mock('@/auth', () => ({
  auth: () => mockAuth(),
}));

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    user: {
      findFirst: mockUserFindFirst,
    },
  }),
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      AI: {
        run: mockAiRun,
      },
    },
  }),
}));

vi.mock('@/lib/quota', () => ({
  checkAndUpdateQuota: (...args: unknown[]) => mockCheckQuota(...args),
  refundQuota: (...args: unknown[]) => mockRefundQuota(...args),
}));

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: vi.fn().mockResolvedValue(true),
}));

describe('Dashboard Web Probe Classification & Formatting', () => {
  it('classifies non-2xx Control Plane HTTP errors without fabricating telemetry', () => {
    for (const [status, statusText, payload] of [
      [401, 'Unauthorized', { error: 'Unauthorized' }],
      [403, 'Forbidden', { error: 'FORBIDDEN', message: 'Token does not belong to current authenticated session.' }],
      [429, 'Too Many Requests', { error: 'QUOTA_EXCEEDED', message: 'Hourly quota limit reached (30/h)' }],
      [500, 'Internal Server Error', null],
    ] as const) {
      const result = classifyWebProbeResponse(false, status, statusText, payload);
      expect(result.kind).toBe('control_plane_error');
      if (result.kind === 'control_plane_error') {
        expect(result.httpStatus).toBe(status);
        expect(result.errorMessage.length).toBeGreaterThan(0);
      }
    }
  });

  it('preserves valid gateway experiment results including synthetic 502/429/444/DROP_444 and real upstream errors', () => {
    for (const [status, executedFault] of [
      [502, '502'],
      [504, '504'],
      [429, '429'],
      [444, '444'],
      [444, 'DROP_444'],
      [500, 'NO_FAULT_TRIGGERED'],
    ] as const) {
      const result = classifyWebProbeResponse(true, 200, 'OK', {
        status,
        executedFault,
        totalLatency: 48,
        telemetry: { t1: 12, t2: 0, t3: 0, colo: 'SJC', w1: [-121.89, 37.34], w3: [-97.8, 37.7] },
      });
      expect(result.kind).toBe('gateway_result');
      if (result.kind === 'gateway_result') {
        expect(result.data.status).toBe(status);
        expect(result.data.executedFault).toBe(executedFault);
      }
    }
  });

  it('separates gateway rejection, gateway offline, and NXDOMAIN responses', () => {
    expect(
      classifyWebProbeResponse(true, 200, 'OK', {
        isAuthError: true,
        isGatewayError: true,
        status: 401,
        telemetry: null,
      }).kind
    ).toBe('gateway_rejection');

    expect(
      classifyWebProbeResponse(true, 200, 'OK', {
        isAuthError: false,
        isGatewayError: true,
        status: 503,
        telemetry: null,
      }).kind
    ).toBe('gateway_offline');

    expect(
      classifyWebProbeResponse(true, 200, 'OK', {
        resolvedIp: 'Unresolved',
        bodyReadFailed: false,
        status: 502,
        telemetry: null,
      }).kind
    ).toBe('nxdomain');
  });

  it('formats missing or non-finite latency values as "--" instead of NaNms', () => {
    expect(formatOptionalMs(undefined)).toBe('--');
    expect(formatOptionalMs(Number.NaN)).toBe('--');
    expect(formatOptionalMs(Number.POSITIVE_INFINITY)).toBe('--');
    expect(formatOptionalMs(12.4, 2)).toBe('25ms');
  });
});

describe('WorldMap SVG Animation keyTimes Monotonicity', () => {
  function assertStrictlyIncreasing(list: number[]) {
    for (let i = 1; i < list.length; i++) {
      expect(list[i]).toBeGreaterThan(list[i - 1]);
    }
    expect(list[0]).toBe(0);
    expect(list[list.length - 1]).toBe(1);
  }

  it.each([
    [0, 0, 0],
    [15, 0, 20],
    [50, 200, 30],
    [500, 5000, 500],
    [10000, 10000, 10000],
    [10000, 0, 10000],
    [0, 10000, 0],
    [1200, 2000, 0],
  ])('keeps every SVG keyTimes sequence strictly monotonic in [0, 1] for T1=%d T2=%d T3=%d', (t1, t2, t3) => {
    const { totalCycle, p1End, p1EndHalf, p2Start, p2End, p2AbortMid } = computeWorldMapAnimationTimings(t1, t2, t3);

    expect(totalCycle).toBeGreaterThanOrEqual(800);
    expect(totalCycle).toBeLessThanOrEqual(4000);

    // Packet 1 motion & opacity
    assertStrictlyIncreasing([0, p1End, Number((p1End + 0.001).toFixed(4)), 1]);
    assertStrictlyIncreasing([0, Number((p1End - 0.001).toFixed(4)), p1End, 1]);
    // Packet 1 abort motion, opacity, burst
    assertStrictlyIncreasing([0, p1EndHalf, p1End, 1]);
    assertStrictlyIncreasing([0, Number((p1EndHalf - 0.001).toFixed(4)), p1EndHalf, p1End, 1]);
    assertStrictlyIncreasing([0, Number((p1End - 0.001).toFixed(4)), p1End, Number(Math.min(p1End + 0.1, 0.999).toFixed(4)), 1]);
    // Packet 2 motion & opacity
    assertStrictlyIncreasing([0, p2Start, p2End, 1]);
    assertStrictlyIncreasing([0, Number((p2Start - 0.001).toFixed(4)), p2Start, Number((p2End - 0.001).toFixed(4)), p2End, 1]);
    // Packet 2 abort motion, opacity, burst
    assertStrictlyIncreasing([0, p2Start, p2AbortMid, 1]);
    assertStrictlyIncreasing([0, Number((p2Start - 0.001).toFixed(4)), p2Start, p2AbortMid, 1]);
    assertStrictlyIncreasing([0, Number((p2AbortMid - 0.001).toFixed(4)), p2AbortMid, Number(Math.min(p2AbortMid + 0.1, 0.999).toFixed(4)), 1]);
  });

  it('avoids duplicate W1 pins when settled, shows HTTP 444 badge, and preserves semantic AI W2_label', () => {
    const settled444 = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        null,
        createElement(WorldMap, {
          w1: [-122.4, 37.8],
          w2: [-118.2, 34.1],
          w3: [-74.2, 40.7],
          t1: 12,
          t2: 0,
          t3: 0,
          fault: '444',
          isPending: false,
        })
      )
    );
    expect(settled444).toContain('HTTP 444 Loss Signal');
    expect(settled444).toContain('Cloud Runner');
    expect(settled444).not.toContain('Client Ingress');

    const pendingRun = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        null,
        createElement(WorldMap, {
          w1: [-122.4, 37.8],
          w2: [-118.2, 34.1],
          w3: [-74.2, 40.7],
          isPending: true,
        })
      )
    );
    expect(pendingRun).toContain('Client Ingress');
    expect(pendingRun).not.toContain('Cloud Runner');

    const aiSemantic = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        null,
        createElement(WorldMap, {
          w1: [-122.4, 37.8],
          w2: [-118.2, 34.1],
          w3: [-74.2, 40.7],
          aiMapData: {
            W1: [139.69, 35.69],
            W2: [103.82, 1.35],
            W3: [-0.12, 51.5],
            T1: 40,
            T2: 300,
            T3: 90,
            W2_label: 'Type Poisoning',
          },
        })
      )
    );
    expect(aiSemantic).toContain('Type Poisoning');
    expect(aiSemantic).not.toContain('Client Ingress');
  });
});

describe('AI AutoFill Route Safety & Conflict Normalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'user_ai_1' } });
    mockUserFindFirst.mockResolvedValue({ id: 'user_ai_1', githubId: 12345 });
    mockCheckQuota.mockResolvedValue({ allowed: true, receipt: { dayKey: '2026-12-22', hourKey: '2026-12-22T15', refunded: false } });
  });

  it('strips non-null data when LLM returns status="error" while preserving the error explanation', async () => {
    mockAiRun.mockResolvedValueOnce({
      response: {
        status: 'error',
        error_message: 'INCOMPLETE_PARAM: Please specify latency in ms.',
        data: {
          targetHostname: 'api.example.com',
          scope: 'Global',
          tokenTtlMinutes: 30,
          faultType: '502',
          distribution: null,
          baseLatency: null,
          jitter: null,
          packetLoss: null,
          mutilationStrategy: 'None',
        },
      },
    });

    const { POST } = await import('../src/app/api/aiops/autofill/route');
    const req = new Request('https://panic.andrewwangdev.com/api/aiops/autofill', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://panic.andrewwangdev.com',
        'Accept-Language': 'en',
      },
      body: JSON.stringify({
        instruction: 'Make it slow',
        currentFormState: { targetHostname: 'api.example.com', faultType: 'latency' },
        turnstileToken: 'mock-token',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('error');
    expect(json.error_message).toContain('INCOMPLETE_PARAM');
    expect(json.data).toBeNull();
  });

  it('cleans conflicting traffic degradation fields on status="success" non-latency faults and upgrades to warning', async () => {
    mockAiRun.mockResolvedValueOnce({
      response: {
        status: 'success',
        conflict_reason: null,
        resolution: null,
        error_message: null,
        data: {
          targetHostname: 'api.example.com',
          scope: 'Global',
          tokenTtlMinutes: 30,
          faultType: '502',
          distribution: 'Normal',
          baseLatency: 400,
          jitter: 50,
          packetLoss: 10,
          mutilationStrategy: 'Empty Shell',
        },
      },
    });

    const { POST } = await import('../src/app/api/aiops/autofill/route');
    const req = new Request('https://panic.andrewwangdev.com/api/aiops/autofill', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://panic.andrewwangdev.com',
        'Accept-Language': 'zh-CN',
      },
      body: JSON.stringify({
        instruction: '返回 502 错误并同时增加 400ms 延迟和空壳变异',
        currentFormState: { targetHostname: 'api.example.com', faultType: 'latency' },
        turnstileToken: 'mock-token',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('warning');
    expect(json.conflict_reason).toContain('502');
    expect(json.resolution).toContain('502');
    expect(json.data).toMatchObject({
      faultType: '502',
      distribution: null,
      baseLatency: null,
      jitter: null,
      packetLoss: null,
      mutilationStrategy: 'None',
    });
  });
});
