/**
 * HMAC-SHA256 Turnstile verification proof helpers used to couple `/api/turnstile`
 * server-side verification with NextAuth `signIn`.
 *
 * Security / threat model notes:
 * - The proof is intentionally stateless (HMAC-SHA256 signed with `AUTH_SECRET`, 5-minute TTL)
 *   rather than backed by a one-time D1 consumption table, avoiding extra D1 write contention
 *   on OAuth sign-in.
 * - Normal OAuth callbacks delete the HttpOnly `pd_turnstile_proof` cookie immediately after
 *   verification. A caller who explicitly captures and replays the cookie within its 5-minute
 *   window can re-enter the GitHub OAuth start step, where GitHub authentication still applies.
 */

export const TURNSTILE_PROOF_COOKIE_NAME = 'pd_turnstile_proof';
export const TURNSTILE_PROOF_TTL_SECONDS = 300;
const TURNSTILE_PROOF_TTL_MS = TURNSTILE_PROOF_TTL_SECONDS * 1000;
const TURNSTILE_PROOF_PURPOSE = 'turnstile-signin-proof-v1';

const encoder = new TextEncoder();

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(`${TURNSTILE_PROOF_PURPOSE}:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Mints a signed `${issuedAtMs}.${hexSignature}` proof token using `AUTH_SECRET`.
 */
export async function createTurnstileProofToken(
  secret: string,
  nowMs: number = Date.now()
): Promise<string> {
  const payload = String(Math.trunc(nowMs));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return `${payload}.${bytesToHex(new Uint8Array(sig))}`;
}

/**
 * Verifies the Turnstile HMAC proof token signature and TTL window.
 */
export async function verifyTurnstileProofToken(
  token: string | undefined | null,
  secret: string,
  nowMs: number = Date.now(),
  maxAgeMs: number = TURNSTILE_PROOF_TTL_MS
): Promise<boolean> {
  if (!token || !secret) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;

  const payload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!/^\d+$/.test(payload) || !/^[0-9a-f]+$/i.test(providedSig)) {
    return false;
  }

  const issuedAtMs = Number(payload);
  if (!Number.isSafeInteger(issuedAtMs)) return false;

  const ageMs = nowMs - issuedAtMs;
  // Reject expired proofs or timestamps skewed far into the future (>30s)
  if (ageMs > maxAgeMs || ageMs < -30_000) {
    return false;
  }

  const key = await importHmacKey(secret);
  const expectedBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  const expectedSig = bytesToHex(new Uint8Array(expectedBuf));
  return timingSafeEqualString(providedSig.toLowerCase(), expectedSig);
}

/**
 * Builds the `Set-Cookie` header value for `pd_turnstile_proof`.
 */
export function buildTurnstileProofSetCookieHeader(
  token: string,
  isProduction: boolean = process.env.NODE_ENV === 'production'
): string {
  const parts = [
    `${TURNSTILE_PROOF_COOKIE_NAME}=${token}`,
    'Path=/',
    `Max-Age=${TURNSTILE_PROOF_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (isProduction) {
    parts.push('Secure');
  }
  return parts.join('; ');
}
