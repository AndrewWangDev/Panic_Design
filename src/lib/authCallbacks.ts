import { getPrisma } from '@/lib/prisma';

/**
 * Resolves and validates the Auth.js JWT payload against the active User record.
 * Returns `null` if the account has been deleted (`githubId IS NULL`) or no longer exists,
 * causing Auth.js to invalidate the session and clear all session cookies.
 */
export async function resolveActiveJwtToken(params: {
  token: Record<string, unknown>;
  account?: unknown;
  profile?: { id?: unknown; login?: unknown } | null;
}): Promise<Record<string, unknown> | null> {
  const { token, account, profile } = params;
  const prisma = getPrisma();

  if (account && profile) {
    const dbUser = await prisma.user.findUnique({
      where: { githubId: Number(profile.id) },
      select: { id: true, jwtSalt: true, avatarUrl: true, githubId: true }
    });

    if (!dbUser || dbUser.githubId === null) {
      return null;
    }

    token.internalId = dbUser.id;
    token.jwtSalt = dbUser.jwtSalt;
    token.githubUsername = profile.login;
    token.avatarUrl = dbUser.avatarUrl;
    return token;
  }

  // Re-verify active account status on every session evaluation so replayed or stale
  // session cookies for deleted accounts (githubId IS NULL) immediately invalidate.
  if (typeof token.internalId === 'string' && token.internalId.length > 0) {
    const activeUser = await prisma.user.findFirst({
      where: { id: token.internalId, githubId: { not: null } },
      select: { id: true, jwtSalt: true, avatarUrl: true, username: true }
    });

    if (!activeUser) {
      return null;
    }

    token.jwtSalt = activeUser.jwtSalt;
    if (activeUser.avatarUrl !== undefined) {
      token.avatarUrl = activeUser.avatarUrl;
    }
    if (activeUser.username) {
      token.githubUsername = activeUser.username;
    }
    return token;
  }

  return null;
}
