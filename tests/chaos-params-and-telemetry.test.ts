import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  aiMinutesToWebTtlState,
  buildWebTtlCreatePayload,
  computeLgpaTelemetryStep,
  resolveTelemetryW1,
  resolveWebTtlSeconds,
  WEB_TTL_MINUTES_MAX,
  WEB_TTL_MINUTES_MIN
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

describe('Chaos Params Canonical TTL & LGPA Telemetry Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockCheckQuota.mockResolvedValue({ allowed: true });
  });

  it('round-trips EVERY integer minute from 3 to 10080 to exact minutes * 60 seconds (PD-F04b)', () => {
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

  it('rejects missing, unknown, and 0,0 x-panic-w1 without fabricating LAX and resets LGPA hysteresis baseline (PD-F03b)', () => {
    expect(resolveTelemetryW1('0,0', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1('unknown', 'ZZZ')).toEqual({ w1: null, w1Source: 'unknown' });
    expect(resolveTelemetryW1(null, 'ZZZ')).toEqual({ w1: null, w1Source: 'missing' });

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

  it('autoFill route prompt clarifies supported mutations and normalizes non-latency warning outputs (PD-F02, PD-F04a)', async () => {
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
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          instruction: 'Inject 502 with Unexpected EOF',
          currentFormState: { targetHostname: 'api.example.com' }
        })
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.status).toBe('warning');
      expect(json.data.mutilationStrategy).toBe('None');
      expect(json.data.baseLatency).toBeNull();

      // Verify System Prompt no longer labels Unexpected EOF / Type Poisoning as unsupported
      const callArgs = mockAiRun.mock.calls[0]?.[1] as { messages?: Array<{ role: string; content: string }> };
      const sysPrompt = callArgs?.messages?.find((m) => m.role === 'system')?.content || '';
      expect(sysPrompt).not.toContain('(like "unexpected EOF" or "type poisoning")');
      expect(sysPrompt).toContain('integer minutes, 3-10080');
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });
});
