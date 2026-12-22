import type { NextResponse } from 'next/server';

const BASE_AUTH_COOKIES = [
  'authjs.session-token',
  '__Secure-authjs.session-token',
  'authjs.csrf-token',
  '__Host-authjs.csrf-token',
  'authjs.callback-url',
  '__Secure-authjs.callback-url',
  'next-auth.session-token',
  '__Secure-next-auth.session-token',
  'next-auth.csrf-token',
  '__Host-next-auth.csrf-token',
  'next-auth.callback-url',
  '__Secure-next-auth.callback-url'
] as const;

const AUTH_COOKIE_NAME_RE = /^(?:__(?:Secure|Host)-)?(?:authjs|next-auth)\.[A-Za-z0-9._-]+$/;

/**
 * Extracts all Auth.js / NextAuth cookie names present on an incoming request
 * (including chunked `.0`, `.1`, ... session cookies and state/PKCE cookies),
 * merged with standard Auth.js cookie names.
 */
export function collectAuthCookieNamesToClear(cookieHeader: string | null): string[] {
  const names = new Set<string>(BASE_AUTH_COOKIES);

  if (cookieHeader) {
    for (const pair of cookieHeader.split(';')) {
      const eqIdx = pair.indexOf('=');
      const rawName = (eqIdx >= 0 ? pair.slice(0, eqIdx) : pair).trim();
      if (rawName && AUTH_COOKIE_NAME_RE.test(rawName)) {
        names.add(rawName);
      }
    }
  }

  return Array.from(names);
}

/**
 * Emits RFC 6265-compliant Set-Cookie expiration headers for every Auth.js / NextAuth cookie,
 * including `__Secure-`, `__Host-`, and chunked session cookies.
 * Never sets `Domain` so `__Host-` prefix invariants remain strictly satisfied.
 */
export function clearAuthSessionCookies(req: Request, response: NextResponse): void {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const isHttps =
    req.url.startsWith('https://') ||
    forwardedProto === 'https' ||
    process.env.NODE_ENV === 'production';

  const cookieNames = collectAuthCookieNamesToClear(req.headers.get('cookie'));

  for (const name of cookieNames) {
    const mustBeSecure =
      name.startsWith('__Secure-') ||
      name.startsWith('__Host-') ||
      isHttps;

    response.cookies.set(name, '', {
      path: '/',
      maxAge: 0,
      expires: new Date(0),
      httpOnly: true,
      sameSite: 'lax',
      ...(mustBeSecure ? { secure: true } : {})
    });
  }
}
