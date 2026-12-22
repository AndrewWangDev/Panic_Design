import { getCloudflareContext } from '@opennextjs/cloudflare';

export const DEFAULT_DATA_PLANE_URL = 'https://gateway.andrewwangdev.com';

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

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
 * Resolves the authoritative Data Plane base URL from explicit Cloudflare `env`,
 * Cloudflare Worker runtime context, or `process.env.DATA_PLANE_URL`, falling back
 * safely to `DEFAULT_DATA_PLANE_URL`.
 */
export function getDataPlaneBaseUrl(env?: unknown): string {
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
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    const normalized = normalizeDataPlaneBaseUrl(candidate);
    if (normalized) return normalized;
    console.warn('[DataPlaneConfig] Ignoring invalid DATA_PLANE_URL value; falling back to default.');
  }

  return DEFAULT_DATA_PLANE_URL;
}
