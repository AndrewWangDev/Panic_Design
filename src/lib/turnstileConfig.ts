/**
 * Public Cloudflare Turnstile Site Key configuration (`PD-009b`).
 * Read exclusively from `NEXT_PUBLIC_TURNSTILE_SITE_KEY` so self-hosted deployments
 * can configure their own site key without modifying source code.
 */
export function getTurnstileSiteKey(
  envSiteKey: string | undefined = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
): string {
  return typeof envSiteKey === 'string' ? envSiteKey.trim() : '';
}
