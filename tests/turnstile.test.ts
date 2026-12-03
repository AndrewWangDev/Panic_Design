import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockVerifyTurnstileToken = vi.fn();
const mockCookieGet = vi.fn();
const mockCookieDelete = vi.fn();
const mockCfEnv: Record<string, string | undefined> = {
  AUTH_SECRET: 'test-turnstile-auth-secret-32-chars-minimum',
  TURNSTILE_SECRET_KEY: 'test-turnstile-secret-key',
  AUTH_CLIENT_ID: 'gh-client-id',
  AUTH_CLIENT_SECRET: 'gh-client-secret'
};
let capturedAuthConfig: Record<string, any> | null = null;

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: (token: string) => mockVerifyTurnstileToken(token)
}));

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: mockCfEnv
  })
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => mockCookieGet(name),
    delete: (name: string) => mockCookieDelete(name)
  })
}));

vi.mock('next-auth', () => ({
  default: (config: Record<string, any>) => {
    capturedAuthConfig = config;
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() };
  }
}));

vi.mock('next-auth/providers/github', () => ({
  default: (opts: Record<string, any>) => ({ id: 'github', ...opts })
}));

vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: 'u1', githubId: 123, username: 'dev' }),
      count: vi.fn().mockResolvedValue(1),
      upsert: vi.fn().mockResolvedValue({ id: 'u1', githubId: 123, username: 'dev' }),
      update: vi.fn().mockResolvedValue({})
    }
  })
}));

describe('Turnstile API (POST /api/turnstile)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects non-JSON request with 415', async () => {
    const { POST } = await import('../src/app/api/turnstile/route');
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'invalid-json'
    });
    const res = await POST(req);
    expect(res.status).toBe(415);
    const json = await res.json();
    expect(json.error).toBe('Content-Type must be application/json');
  });

  it('rejects invalid JSON request body with 400', async () => {
    const { POST } = await import('../src/app/api/turnstile/route');
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json'
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
  });

  it('rejects missing or abnormally short token with 400', async () => {
    const { POST } = await import('../src/app/api/turnstile/route');
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'short' })
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain('Invalid turnstile token format');
  });

  it('validates legitimate token successfully', async () => {
    mockVerifyTurnstileToken.mockResolvedValueOnce(true);
    const { POST } = await import('../src/app/api/turnstile/route');
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.195'
      },
      body: JSON.stringify({ token: '0.valid_turnstile_token_example_1234567890' })
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
  });

  it('fails closed with 500 before verifyTurnstileToken when AUTH_SECRET is missing in production (PD-F08d)', async () => {
    const prevEnv = process.env.NODE_ENV;
    const origAuthSecret = mockCfEnv.AUTH_SECRET;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete mockCfEnv.AUTH_SECRET;
    const prevProcessAuth = process.env.AUTH_SECRET;
    delete process.env.AUTH_SECRET;
    try {
      const { POST } = await import('../src/app/api/turnstile/route');
      const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.196'
        },
        body: JSON.stringify({ token: '0.valid_turnstile_token_example_1234567890' })
      });
      const res = await POST(req);
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(mockVerifyTurnstileToken).not.toHaveBeenCalled();
    } finally {
      mockCfEnv.AUTH_SECRET = origAuthSecret;
      if (prevProcessAuth !== undefined) process.env.AUTH_SECRET = prevProcessAuth;
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });

  it('enforces IP rate limiting (15 req/min)', async () => {
    mockVerifyTurnstileToken.mockResolvedValue(true);
    const { POST } = await import('../src/app/api/turnstile/route');
    const ip = '198.51.100.77';

    // Send 15 requests
    for (let i = 0; i < 15; i++) {
      const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': ip
        },
        body: JSON.stringify({ token: '0.valid_turnstile_token_example_1234567890' })
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
    }

    // 16th request should be blocked with 429
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': ip
      },
      body: JSON.stringify({ token: '0.valid_turnstile_token_example_1234567890' })
    });
    const res = await POST(req);
    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.error).toContain('Too many verification attempts');
  });

  it('issues HttpOnly pd_turnstile_proof cookie on valid verification and rejects forged/expired proofs (PD-SEC-03)', async () => {
    const {
      TURNSTILE_PROOF_COOKIE_NAME,
      createTurnstileProofToken,
      verifyTurnstileProofToken
    } = await import('../src/lib/turnstileProof');

    mockVerifyTurnstileToken.mockResolvedValueOnce(true);
    const { POST } = await import('../src/app/api/turnstile/route');
    const req = new Request('https://panic.andrewwangdev.com/api/turnstile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '203.0.113.210'
      },
      body: JSON.stringify({ token: '0.valid_turnstile_token_example_1234567890' })
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`${TURNSTILE_PROOF_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const match = setCookie.match(new RegExp(`${TURNSTILE_PROOF_COOKIE_NAME}=([^;]+)`));
    expect(match).not.toBeNull();
    const proof = match![1];

    expect(await verifyTurnstileProofToken(proof, mockCfEnv.AUTH_SECRET!)).toBe(true);
    expect(await verifyTurnstileProofToken(proof, 'wrong-secret')).toBe(false);
    const tamperedProof = `${proof.slice(0, -1)}${proof.endsWith('f') ? '0' : 'f'}`;
    expect(await verifyTurnstileProofToken(tamperedProof, mockCfEnv.AUTH_SECRET!)).toBe(false);

    const expiredProof = await createTurnstileProofToken(mockCfEnv.AUTH_SECRET!, Date.now() - 400_000);
    expect(await verifyTurnstileProofToken(expiredProof, mockCfEnv.AUTH_SECRET!)).toBe(false);
  });

  it('requires valid pd_turnstile_proof cookie in production NextAuth signIn callback (PD-SEC-03)', async () => {
    const prevEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      const { auth } = await import('../src/auth');
      await auth();
      expect(capturedAuthConfig?.callbacks?.signIn).toBeTypeOf('function');
      const signInCb = capturedAuthConfig!.callbacks.signIn;

      // Missing proof cookie -> rejected before Prisma user lookup/creation
      mockCookieGet.mockReturnValueOnce(undefined);
      const missingResult = await signInCb({
        user: { name: 'Dev', email: 'dev@example.com' },
        account: { provider: 'github' },
        profile: { id: 123, login: 'dev' }
      });
      expect(missingResult).toBe('/?error=TurnstileRequired');

      // Forged proof cookie -> rejected
      mockCookieGet.mockReturnValueOnce({ value: '12345.deadbeef' });
      const forgedResult = await signInCb({
        user: { name: 'Dev', email: 'dev@example.com' },
        account: { provider: 'github' },
        profile: { id: 123, login: 'dev' }
      });
      expect(forgedResult).toBe('/?error=TurnstileRequired');

      // Valid HMAC proof cookie -> allowed & consumed
      const { createTurnstileProofToken, TURNSTILE_PROOF_COOKIE_NAME } = await import('../src/lib/turnstileProof');
      const validProof = await createTurnstileProofToken(mockCfEnv.AUTH_SECRET!);
      mockCookieGet.mockReturnValueOnce({ value: validProof });
      const okResult = await signInCb({
        user: { name: 'Dev', email: 'dev@example.com' },
        account: { provider: 'github' },
        profile: { id: 123, login: 'dev' }
      });
      expect(okResult).toBe(true);
      expect(mockCookieDelete).toHaveBeenCalledWith(TURNSTILE_PROOF_COOKIE_NAME);

      // PD-INFO-04: Missing TURNSTILE_SECRET_KEY or AUTH_SECRET in production must Fail-Closed
      const origTurnstileKey = mockCfEnv.TURNSTILE_SECRET_KEY;
      const origAuthSecret = mockCfEnv.AUTH_SECRET;
      try {
        delete mockCfEnv.TURNSTILE_SECRET_KEY;
        mockCookieGet.mockReturnValueOnce({ value: validProof });
        const missingTurnstileSecretRes = await signInCb({
          user: { name: 'Dev', email: 'dev@example.com' },
          account: { provider: 'github' },
          profile: { id: 123, login: 'dev' }
        });
        expect(missingTurnstileSecretRes).toBe('/?error=TurnstileRequired');

        mockCfEnv.TURNSTILE_SECRET_KEY = origTurnstileKey;
        delete mockCfEnv.AUTH_SECRET;
        mockCookieGet.mockReturnValueOnce({ value: validProof });
        const missingAuthSecretRes = await signInCb({
          user: { name: 'Dev', email: 'dev@example.com' },
          account: { provider: 'github' },
          profile: { id: 123, login: 'dev' }
        });
        expect(missingAuthSecretRes).toBe('/?error=TurnstileRequired');
      } finally {
        mockCfEnv.TURNSTILE_SECRET_KEY = origTurnstileKey;
        mockCfEnv.AUTH_SECRET = origAuthSecret;
      }
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });
});
