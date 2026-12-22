import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { authenticateApiKey } from '@/lib/apiKey';
import { getPrisma } from '@/lib/prisma';
import { validateSameOrigin } from '@/lib/security';
import { extractEdgeMetadata, revokeAllChaosTokensForUser } from '@/lib/services/chaosTokens';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const hasBearerPrefix = Boolean(authHeader && /^Bearer\s+/i.test(authHeader.trim()));
    const hasBrowserOrigin = Boolean(req.headers.get('origin') || req.headers.get('referer'));

    let userId: string | null = null;
    let source: 'WEB_DASHBOARD' | 'AGENT_API' = 'WEB_DASHBOARD';

    if (hasBearerPrefix) {
      // M2M Bearer flow: allow non-browser requests without Origin, but enforce same-origin if browser headers exist.
      if (hasBrowserOrigin && !validateSameOrigin(req)) {
        return NextResponse.json({ error: 'Forbidden: Cross-Origin Request Blocked' }, { status: 403 });
      }
      const apiKeyUser = await authenticateApiKey(authHeader);
      if (!apiKeyUser) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      userId = apiKeyUser.id;
      source = 'AGENT_API';
    } else {
      // Browser session flow: strictly enforce same-origin CSRF guard first.
      if (!validateSameOrigin(req)) {
        return NextResponse.json({ error: 'Forbidden: Cross-Origin Request Blocked' }, { status: 403 });
      }

      const session = await auth();
      if (!session?.user?.id) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const prisma = getPrisma();
      const user = await prisma.user.findFirst({
        where: { id: session.user.id, githubId: { not: null } }
      });
      if (!user) {
        return NextResponse.json({ error: 'User not found or account deleted' }, { status: 401 });
      }
      userId = user.id;
      source = 'WEB_DASHBOARD';
    }

    const result = await revokeAllChaosTokensForUser(userId, source, extractEdgeMetadata(req.headers));
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, message: result.message },
        {
          status: result.status,
          ...(result.retryAfterSeconds !== undefined
            ? { headers: { 'Retry-After': String(result.retryAfterSeconds) } }
            : {})
        }
      );
    }

    return NextResponse.json(result.data);
  } catch (error) {
    console.error('Revoke All Tokens Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
