import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider } from '../src/components/LanguageProvider';
import WorldMap, { type AiMapData } from '../src/components/WorldMap';
import { getWhatIfErrorMessage, selectWhatIfRunTelemetry } from '../src/app/dashboard/what-if';
import {
  aiMinutesToWebTtlState,
  applyWebRunOutcomeToPostMortem,
  buildTokenPreviewPayload,
  buildWebTtlCreatePayload,
  computeLgpaTelemetryStep,
  decodeJwtForPreview,
  formatFaultDisplayName,
  parseCoordHeader,
  resolveTelemetryW1,
  resolveWebTtlSeconds,
  sampleSimulatedLatencyMs,
  WEB_TTL_MINUTES_MAX,
  WEB_TTL_MINUTES_MIN,
  type PostMortemCounters
} from '../src/lib/chaosParams';

const mockAiRun = vi.fn();
const mockAuth = vi.fn();
const mockCheckQuota = vi.fn();

vi.mock('@/auth', () => ({
  auth: () => mockAuth()
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      AI: { run: (...args: unknown[]) => mockAiRun(...args) },
      TURNSTILE_SECRET_KEY: 'test-turnstile'
    }
  })
}));

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    user: {
      findFirst: vi.fn().mockResolvedValue({ id: 'u1', githubId: 'gh_1' })
    }
  })
}));

vi.mock('@/lib/quota', () => ({
  checkAndUpdateQuota: (...args: unknown[]) => mockCheckQuota(...args),
  refundQuota: vi.fn()
}));

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: vi.fn().mockResolvedValue(true)
}));

function expectAiTiming(response: Response, stages: string[]) {
  const header = response.headers.get('Server-Timing');
  expect(header).not.toBeNull();
  const entries = header!.split(', ');
  expect(entries.map(entry => entry.split(';')[0])).toEqual(stages);
  for (const entry of entries) expect(entry).toMatch(/^[a-z]+;dur=\d+\.\d{2}$/);
}

const successStages = [
  'origin', 'session', 'account', 'request', 'siteverify', 'quota', 'prompt',
  'inference', 'decode', 'validate', 'response', 'total',
];

function whatIfRequest(instruction: string, baseline: unknown = {}, language?: string) {
  return new Request('https://panic.andrewwangdev.com/api/aiops', {
    method: 'POST',
    headers: {
      host: 'panic.andrewwangdev.com',
      origin: 'https://panic.andrewwangdev.com',
      'content-type': 'application/json',
      ...(language ? { 'accept-language': language } : {}),
    },
    body: JSON.stringify({ instruction, baseline, turnstileToken: 'synthetic-token' }),
  });
}

const suggestedPositions = {
  W1: [2.35, 48.86], W2: [103.82, 1.35], W3: [139.69, 35.69],
  T1: 24, T2: 250, T3: 40, w2_colo: 'SIN', W2_label: '+200 ms',
};

describe('Chaos Params Canonical TTL & LGPA Telemetry Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockCheckQuota.mockResolvedValue({ allowed: true });
  });

  it('round-trips EVERY integer minute from 3 to 10080 to exact minutes * 60 seconds', () => {
    for (let minutes = WEB_TTL_MINUTES_MIN; minutes <= WEB_TTL_MINUTES_MAX; minutes++) {
      const state = aiMinutesToWebTtlState(minutes);
      const payload = buildWebTtlCreatePayload({
        ttl: state.ttl,
        customTtl: state.customTtlHours,
        customTtlSeconds: state.customTtlSeconds
      });
      const resolved = resolveWebTtlSeconds(payload);
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.expSeconds).toBe(minutes * 60);
      }
    }
  });

  it('rejects missing, unknown, 0,0, and empty-component headers (,30 / 120,) without fabricating fallback coordinates and resets hysteresis baseline', () => {
    expect(parseCoordHeader(',30')).toBeNull();
    expect(parseCoordHeader('120,')).toBeNull();
    expect(parseCoordHeader('NaN,30')).toBeNull();
    expect(parseCoordHeader('-122.3933,37.7697')).toEqual([-122.3933, 37.7697]);

    expect(resolveTelemetryW1('0,0', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1(',30', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1('120,', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1('unknown', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1(null, 'ZZZ')).toEqual({ w1: null, w1Source: 'missing' });
    expect(resolveTelemetryW1('-122.3933,37.7697', 'SFO')).toEqual({ w1: [-122.3933, 37.7697], w1Source: 'edge_header' });

    // Known EDGE_TOPOLOGY colo resolves even when header is unknown
    const sfo = resolveTelemetryW1('unknown', 'SFO');
    expect(sfo.w1Source).toBe('colo_dict');
    expect(sfo.w1).not.toBeNull();
    expect(sfo.w1![0]).toBeCloseTo(-122.3933, 3);

    // Step 1: establish a valid Hysteresis baseline
    const first = computeLgpaTelemetryStep({
      t1OneWayMs: 25,
      t3OneWayMs: 15,
      w1: [-122.3933, 37.7697],
      w3: [139.6917, 35.6895],
      reportedColo: 'SFO',
      isFirst: true,
      baseline: { t1: null, w2: null, w2Colo: null, w2Dist: null }
    });
    expect(first.w2).not.toBeNull();
    expect(first.nextBaseline.w2).not.toBeNull();

    // Step 2: subsequent probe has unknown/null W1 with nearly identical T1 -> must NOT reuse Hysteresis baseline
    const invalidStep = computeLgpaTelemetryStep({
      t1OneWayMs: 26,
      t3OneWayMs: 15,
      w1: null,
      w3: [139.6917, 35.6895],
      reportedColo: 'ZZZ',
      isFirst: false,
      baseline: first.nextBaseline
    });
    expect(invalidStep.w2).toBeNull();
    expect(invalidStep.isHysteresisTriggered).toBe(false);
    expect(invalidStep.skippedReason).toBe('invalid_coordinates');
    expect(invalidStep.nextBaseline).toEqual({
      t1: null,
      w2: null,
      w2Colo: null,
      w2Dist: null
    });
  });

  it('rejects explicit null or conflicting TTL fields in resolveWebTtlSeconds', () => {
    expect(resolveWebTtlSeconds({ ttlSeconds: null, customTtl: 1 }).ok).toBe(false);
    expect(resolveWebTtlSeconds({ customTtl: null }).ok).toBe(false);
    expect(resolveWebTtlSeconds({ ttlSeconds: 600, customTtl: 24 }).ok).toBe(false);
    expect(resolveWebTtlSeconds({ ttlSeconds: 420, customTtl: 420 / 3600 })).toEqual({
      ok: true,
      expSeconds: 420,
      ttlHours: 420 / 3600
    });
  });

  it.each([
    ['切换到 HTTP 502 并设置 Unexpected EOF', 'en', 'Simplified Chinese', '与流量降级', '会提前结束请求'],
    ['Inject 502 with Unexpected EOF', 'zh-CN', 'English', 'conflicts with traffic degradation', 'ends the request early'],
  ])('localizes and normalizes AutoFill warnings in the instruction language', async (instruction, locale, narrative, conflict, resolution) => {
    mockAiRun.mockResolvedValueOnce({
      response: {
        status: 'warning',
        conflict_reason: 'HTTP error code conflicts with payload mutation',
        resolution: 'Ignored traffic/payload mutations since HTTP Error Codes terminate the request early.',
        error_message: null,
        data: {
          targetHostname: 'api.example.com',
          scope: 'Global',
          tokenTtl: 15,
          faultType: '502',
          distribution: 'Uniform',
          baseLatency: 200,
          jitter: 10,
          packetLoss: 5,
          mutilationStrategy: 'Unexpected EOF'
        }
      }
    });

    const prevEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    try {
      const { POST } = await import('../src/app/api/aiops/autofill/route');
      const req = new Request('https://panic.andrewwangdev.com/api/aiops/autofill', {
        method: 'POST',
        headers: {
          host: 'panic.andrewwangdev.com',
          origin: 'https://panic.andrewwangdev.com',
          'content-type': 'application/json',
          'accept-language': locale
        },
        body: JSON.stringify({
          instruction,
          currentFormState: { targetHostname: 'api.example.com', mutilationStrategy: 'Unexpected EOF' }
        })
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      expectAiTiming(res, successStages);
      const json = await res.json();
      expect(json.status).toBe('warning');
      expect(json.conflict_reason).toContain(conflict);
      expect(json.resolution).toContain(resolution);
      expect(json.data.mutilationStrategy).toBe('None');
      expect(json.data.baseLatency).toBeNull();

      // Verify System Prompt no longer labels Unexpected EOF / Type Poisoning as unsupported
      const callArgs = mockAiRun.mock.calls[0]?.[1] as { messages?: Array<{ role: string; content: string }> };
      const sysPrompt = callArgs?.messages?.find((m) => m.role === 'system')?.content || '';
      expect(sysPrompt).not.toContain('(like "unexpected EOF" or "type poisoning")');
      expect(sysPrompt).toContain('integer minutes, 3-10080');
      expect(sysPrompt).toContain(`in ${narrative}`);
      expect(sysPrompt).toContain('carry forward compatible settings');
      const userPrompt = callArgs.messages?.find((m) => m.role === 'user')?.content || '';
      expect(userPrompt).toContain('"mutilationStrategy": "Unexpected EOF"');
      expect(userPrompt.split('</form_directive>')[1]).toContain(`in ${narrative}`);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });

  it.each([
    ['Add 200 ms of edge latency.', 'zh-CN', 'Use English'],
    ['网关增加 200 毫秒延迟。', 'en', 'Use Simplified Chinese'],
    ['网关增加 200 毫秒延迟。', undefined, 'Use Simplified Chinese'],
    ['HTTP 502', 'zh-CN', 'Use Simplified Chinese'],
    ['HTTP 502', 'en', 'Use English'],
    ['HTTP 502 api.example.com', 'zh-CN', 'Use Simplified Chinese'],
    ['502', undefined, 'Use English'],
  ])('uses the What-if instruction language before the interface preference', async (instruction, language, prompt) => {
    mockAiRun.mockResolvedValueOnce({ response: { map_data: { T2: 200 }, insight: {} } });
    const { POST } = await import('../src/app/api/aiops/route');
    expect((await POST(whatIfRequest(instruction, {}, language))).status).toBe(200);
    const messages = mockAiRun.mock.calls[0][1].messages;
    expect(messages[0].content).toContain(prompt);
    expect(messages[1].content).toContain(instruction);
    expect(messages[1].content.split('</experiment_instruction>')[1]).toContain(prompt);
  });

  it('keeps a large RUN preview out of What-if without dropping map and execution telemetry', async () => {
    const runTelemetry = {
      t1: 15,
      t2: 200,
      t3: 24,
      status: 200,
      executedFault: 'latency',
      responseBody: 'upstream-preview '.repeat(600),
    };
    const baseline = {
      targetHost: 'api.example.com',
      w1: [-122.4, 37.8],
      w2: [-118.2, 34.1],
      w3: [-74.2, 40.7],
      t1_rtt: 30,
      t3_rtt: 48,
    };
    const { POST } = await import('../src/app/api/aiops/route');
    const submit = (telemetry: unknown) => POST(new Request('https://panic.andrewwangdev.com/api/aiops', {
      method: 'POST',
      headers: {
        host: 'panic.andrewwangdev.com',
        origin: 'https://panic.andrewwangdev.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        instruction: 'Estimate the impact of 200 ms of edge latency',
        turnstileToken: 'synthetic-token',
        baseline: { ...baseline, telemetry },
      }),
    }));

    const oversized = await submit(runTelemetry);
    expect(oversized.status).toBe(400);
    expectAiTiming(oversized, ['origin', 'session', 'account', 'request', 'response', 'total']);
    expect(getWhatIfErrorMessage(await oversized.json())).toBe('Baseline telemetry payload is too large.');
    expect(mockCheckQuota).not.toHaveBeenCalled();
    expect(mockAiRun).not.toHaveBeenCalled();

    mockAiRun.mockResolvedValueOnce({ response: { map_data: { T1: 30, T2: 200, T3: 48 } } });
    const response = await submit(selectWhatIfRunTelemetry(runTelemetry));
    expect(response.status).toBe(200);
    expectAiTiming(response, successStages);
    expect((await response.json()).map_data).toMatchObject({ T1: 30, T2: 200, T3: 48 });
    expect(mockCheckQuota).toHaveBeenCalledTimes(1);
    expect(mockAiRun).toHaveBeenCalledTimes(1);
    const prompt = mockAiRun.mock.calls[0][1].messages[1].content;
    const context = JSON.parse(prompt.slice(prompt.indexOf('{'), prompt.lastIndexOf('}') + 1));
    expect(context).toEqual({
      ...baseline,
      telemetry: { t1: 15, t2: 200, t3: 24, status: 200, executedFault: 'latency' },
    });
  });

  it.each([
    'Add 200 ms of edge latency and keep the existing locations.',
    '网关增加 200 毫秒延迟，所有节点保持不变。',
  ])('preserves the RUN upstream pin and both LGPA SVG segments for %s', async instruction => {
    const w1: [number, number] = [-122.4, 37.8];
    const w3: [number, number] = [-74.2, 40.7];
    const { w2 } = computeLgpaTelemetryStep({
      t1OneWayMs: 12,
      t3OneWayMs: 20,
      w1,
      w3,
      reportedColo: 'SFO',
      isFirst: true,
      baseline: { t1: null, w2: null, w2Colo: null, w2Dist: null },
    });
    expect(w2).not.toBeNull();
    mockAiRun.mockResolvedValueOnce({ response: {
      map_data: suggestedPositions,
      insight: {
        w1Colo: 'CDG', w2Colo: 'SIN', w3Ip: '192.0.2.21',
        influence: [{ object: 'Gateway', severity: ' ', content: 'Increased response times.' }],
      },
    } });

    const { POST } = await import('../src/app/api/aiops/route');
    const response = await POST(whatIfRequest(instruction, { w1, w2, w3 }));
    const result = await response.json();
    expect(result.map_data).toMatchObject({
      W1: null, W2: null, W3: null, T1: 24, T2: 250, T3: 40, w2_colo: '', W2_label: '+200 ms',
    });
    expect(result.insight).toMatchObject({
      w1Colo: '', w2Colo: '', w3Ip: '',
      influence: [{ object: 'Gateway', severity: '🟡', content: 'Increased response times.' }],
    });

    const render = (target: [number, number] | null, aiMapData?: AiMapData) => renderToStaticMarkup(
      createElement(LanguageProvider, null, createElement(WorldMap, {
        w1, w2, w3: target, t1: 24, t2: 50, t3: 40, aiMapData,
      })),
    );
    const run = render(w3);
    const forecast = render(w3, result.map_data);
    expect(forecast).toContain('Upstream Target');
    for (const segment of [1, 2]) {
      const pattern = new RegExp(`id="route-${segment}" d="([^"]+)"`);
      const expectedPath = run.match(pattern)?.[1];
      expect(expectedPath).toBeTruthy();
      expect(forecast.match(pattern)?.[1]).toBe(expectedPath);
    }
    const unresolved = render(null, result.map_data);
    expect(unresolved).not.toContain('Upstream Target');
    expect(unresolved).not.toContain('id="route-2"');
  });

  it.each([
    ['Move W3 to Tokyo; add 200 ms latency.', null, [139.69, 35.69]],
    ['将 W3 移到东京；增加 200 毫秒延迟。', null, [139.69, 35.69]],
    ['Do not move W3 to Tokyo.', null, null],
    ['不要将 W3 移到东京。', null, null],
    ['Simulate trans-Pacific latency of 200 ms.', null, null],
    ['Move W3 to Tokyo.', 'LOGICAL_CONFLICT', null],
  ])('restricts coordinate overrides to an explicit non-conflicting request: %s', async (instruction, warningCode, expectedW3) => {
    mockAiRun.mockResolvedValueOnce({ response: { warning_code: warningCode, map_data: suggestedPositions } });
    const { POST } = await import('../src/app/api/aiops/route');
    const response = await POST(whatIfRequest(instruction));
    expect((await response.json()).map_data).toMatchObject({ W1: null, W2: null, W3: expectedW3 });
  });

  it('uses only readable What-if error fields in the modal', () => {
    expect(getWhatIfErrorMessage({ error_message: 'Instruction required', error: 'Bad Request' })).toBe('Instruction required');
    expect(getWhatIfErrorMessage({ error: 'Unauthorized', raw: 'upstream-only content' })).toBe('Unauthorized');
    expect(getWhatIfErrorMessage({ error_message: {}, error: ' ' })).toBeUndefined();
    expect(getWhatIfErrorMessage(null)).toBeUndefined();
  });

  it('formats 444 accurately, matches DP latency distribution formulas, and builds schema-honest JWT previews', () => {
    expect(formatFaultDisplayName('444')).toBe('444 No Response');
    expect(formatFaultDisplayName('502')).toBe('502 Bad Gateway');
    expect(formatFaultDisplayName('504')).toBe('504 Gateway Timeout');
    expect(formatFaultDisplayName('429')).toBe('429 Rate Limit');

    // Spikes: 5% threshold -> full jitter (+200), >= 0.05 -> base (1000)
    expect(sampleSimulatedLatencyMs(1000, 200, 'Spikes', 0, () => 0.049)).toBe(1200);
    expect(sampleSimulatedLatencyMs(1000, 200, 'Spikes', 0, () => 0.05)).toBe(1000);
    expect(sampleSimulatedLatencyMs(1000, 200, 'Spikes', 0, () => 0.90)).toBe(1000);

    // Normal: u=exp(-1/2), v=0 => z=1 => num=0.6 => base + (0.2)*jitter = 1000 + 40 = 1040 (matches DP L + (J/5)Z)
    const seq = [Math.exp(-0.5), 1.0];
    let idx = 0;
    expect(sampleSimulatedLatencyMs(1000, 200, 'Normal', 0, () => seq[idx++])).toBe(1040);

    // Normal out-of-range beyond ±5σ falls back to base latency (1000)
    const extremeSeq = [1e-12, 1.0];
    let extIdx = 0;
    expect(sampleSimulatedLatencyMs(1000, 200, 'Normal', 0, () => extremeSeq[extIdx++])).toBe(1000);

    // Preview payload includes honest schema & supports 444 without fake signature
    const preview = buildTokenPreviewPayload({
      targetHost: 'api.example.com',
      scope: 'Global',
      fault: '444',
      latency: 0,
      jitter: 0,
      distribution: 'Uniform',
      packetLoss: 0,
      mutilationStrategy: 'None',
      ttlSeconds: 900
    });
    expect(preview.payload.fault).toBe('444');
    expect(preview.payload.source).toBe('WEB_DASHBOARD');
    expect(preview.signature).toContain('server-side');
    expect(preview.payload).not.toHaveProperty('compliance_domain');

    // Real JWT decoding helper
    const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const decoded = decodeJwtForPreview(`${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ fault: '444', source: 'WEB_DASHBOARD' })}.abcdef1234567890`);
    expect(decoded?.mode).toBe('decoded');
    expect(decoded?.payload.fault).toBe('444');
  });

  it('drives Web RUN Post-Mortem counters strictly from X-Chaos-Executed-Fault without status-code or body-keyword inference', () => {
    const empty: PostMortemCounters = {
      fastFailCount: 0,
      mutilationCount: 0,
      failOpenCount: 0,
      t1Sum: 0,
      t1Count: 0,
      t3Sum: 0,
      t3Count: 0,
      totalRttSum: 0,
      totalRttCount: 0,
      packetDropCount: 0,
      totalRequests: 0,
      sentCount: 0,
      receivedCount: 0
    };

    // 1. Natural upstream error (HTTP 502) or active no-fault with adversarial body keywords must NOT inflate chaos counters
    const s1 = applyWebRunOutcomeToPostMortem(empty, {
      executedFault: 'UPSTREAM_ERROR',
      t1: 12,
      t3: 30,
      totalLatency: 84
    });
    expect(s1.fastFailCount).toBe(0);
    expect(s1.mutilationCount).toBe(0);
    expect(s1.packetDropCount).toBe(0);
    expect(s1.failOpenCount).toBe(0);
    expect(s1.t3Count).toBe(1);

    const s2 = applyWebRunOutcomeToPostMortem(s1, {
      executedFault: 'NO_FAULT_TRIGGERED',
      t1: 10,
      t3: 20,
      totalLatency: 60
    });
    expect(s2.fastFailCount).toBe(0);
    expect(s2.mutilationCount).toBe(0);
    expect(s2.packetDropCount).toBe(0);
    expect(s2.t3Count).toBe(2);

    // 2. Synthetic 502 increments fastFailCount and skips T3 accumulation
    const s3 = applyWebRunOutcomeToPostMortem(s2, {
      executedFault: '502',
      t1: 8,
      t3: 5,
      totalLatency: 16
    });
    expect(s3.fastFailCount).toBe(1);
    expect(s3.t3Count).toBe(2);

    // 3. Probabilistic drop (DROP_444) increments packetDropCount and skips T3 accumulation
    const s4 = applyWebRunOutcomeToPostMortem(s3, {
      executedFault: 'DROP_444',
      t1: 9,
      t3: 0,
      totalLatency: 18
    });
    expect(s4.packetDropCount).toBe(1);
    expect(s4.fastFailCount).toBe(1);
    expect(s4.t3Count).toBe(2);

    // 4. Actual mutation increments mutilationCount and preserves T3
    const s5 = applyWebRunOutcomeToPostMortem(s4, {
      executedFault: 'MUTATION:Type Poisoning',
      t1: 11,
      t3: 25,
      totalLatency: 150
    });
    expect(s5.mutilationCount).toBe(1);
    expect(s5.t3Count).toBe(3);

    // 5. Fail-open passthrough (including upstream error) increments failOpenCount only
    const s6 = applyWebRunOutcomeToPostMortem(s5, {
      executedFault: 'PASSTHROUGH_UPSTREAM_ERROR',
      t1: 7,
      t3: 0,
      totalLatency: 14
    });
    expect(s6.failOpenCount).toBe(1);
    expect(s6.fastFailCount).toBe(1);

    // 6. Missing executedFault (e.g. gateway offline / rejected) increments none of the fault counters
    const s7 = applyWebRunOutcomeToPostMortem(s6, {
      executedFault: null,
      t1: 5,
      t3: 0,
      totalLatency: 10
    });
    expect(s7.fastFailCount).toBe(1);
    expect(s7.mutilationCount).toBe(1);
    expect(s7.packetDropCount).toBe(1);
    expect(s7.failOpenCount).toBe(1);
    expect(s7.totalRequests).toBe(7);
  });
});
