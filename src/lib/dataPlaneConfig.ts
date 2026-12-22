import { getCloudflareContext } from '@opennextjs/cloudflare';

export const DEFAULT_DATA_PLANE_URL = 'https://gateway.andrewwangdev.com';

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export class InvalidDataPlaneUrlError extends Error {
  readonly code = 'INVALID_DATA_PLANE_URL';
  readonly rawValue: string;

  constructor(rawValue: string, message?: string) {
    super(
      message ||
        'Invalid DATA_PLANE_URL configuration. Expected an https:// origin (or loopback http://localhost / http://127.0.0.1 for local testing) without embedded credentials.'
    );
    this.name = 'InvalidDataPlaneUrlError';
    this.rawValue = rawValue;
  }
}

export type DataPlaneUrlResolution =
  | { ok: true; url: string; configured: boolean }
  | { ok: false; error: string; rawValue: string };

/**
 * Validates and normalizes a configured Data Plane base URL.
 * Allows `https:` for any host without embedded credentials, and `http:` strictly
 * for loopback hosts (`localhost`, `127.0.0.1`, `::1`) during local development/preview.
 * Returns `null` if the input is invalid or unsafe.
 */
export function normalizeDataPlaneBaseUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return null;

  if (protocol === 'http:') {
    if (!LOCAL_HTTP_HOSTS.has(hostname)) {
      return null;
    }
  } else if (protocol !== 'https:') {
    return null;
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

/**
 * Resolves the authoritative Data Plane base URL while strictly distinguishing
 * between an unset configuration (falls back to the official default) and an
 * explicitly misconfigured value (returns a fail-closed error instead of silently
 * routing experiment tokens to the official Gateway).
 */
export function resolveDataPlaneBaseUrl(env?: unknown): DataPlaneUrlResolution {
  const candidates: unknown[] = [];

  if (env && typeof env === 'object' && 'DATA_PLANE_URL' in env) {
    candidates.push((env as { DATA_PLANE_URL?: unknown }).DATA_PLANE_URL);
  }

  try {
    const cf = getCloudflareContext();
    const cfEnv = cf?.env as Record<string, unknown> | undefined;
    if (cfEnv && 'DATA_PLANE_URL' in cfEnv) {
      candidates.push(cfEnv.DATA_PLANE_URL);
    }
  } catch {
    // Outside Cloudflare runtime context (e.g., Next.js dev or Vitest)
  }

  candidates.push(process.env.DATA_PLANE_URL);

  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue;
    if (typeof candidate === 'string' && candidate.trim() === '') continue;

    const normalized = normalizeDataPlaneBaseUrl(candidate);
    if (normalized) {
      return { ok: true, url: normalized, configured: true };
    }

    const rawValue = typeof candidate === 'string' ? candidate.trim() : String(candidate);
    return {
      ok: false,
      rawValue,
      error:
        'Invalid DATA_PLANE_URL configuration. Use an https:// origin (or loopback http://localhost / http://127.0.0.1 for local testing) without embedded credentials.'
    };
  }

  return { ok: true, url: DEFAULT_DATA_PLANE_URL, configured: false };
}

/**
 * Returns the authoritative Data Plane base URL, falling back to `DEFAULT_DATA_PLANE_URL`
 * ONLY when `DATA_PLANE_URL` is unset. Throws `InvalidDataPlaneUrlError` when an explicit
 * `DATA_PLANE_URL` value is invalid so callers never silently transmit tokens to the wrong Gateway.
 */
export function getDataPlaneBaseUrl(env?: unknown): string {
  const resolved = resolveDataPlaneBaseUrl(env);
  if (!resolved.ok) {
    throw new InvalidDataPlaneUrlError(resolved.rawValue, resolved.error);
  }
  return resolved.url;
}

/**
 * Formats a normalized Data Plane base URL into display pieces for terminal logs and curl examples.
 */
export function formatGatewayDisplay(baseUrl: string): {
  baseUrl: string;
  requestUrl: string;
  host: string;
  isHttps: boolean;
} {
  const trimmed = baseUrl.replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    return {
      baseUrl: trimmed,
      requestUrl: `${trimmed}/`,
      host: parsed.host,
      isHttps: parsed.protocol === 'https:'
    };
  } catch {
    return {
      baseUrl: trimmed,
      requestUrl: `${trimmed}/`,
      host: trimmed,
      isHttps: trimmed.startsWith('https://')
    };
  }
}
