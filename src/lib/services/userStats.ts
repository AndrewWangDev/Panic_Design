import { getPrisma } from '@/lib/prisma';
import { countActiveTokens } from '@/lib/tokenMinting';

export interface UserQuotaStats {
  tokens: number;
  dailyUsage: number;
  dailyLimit: number;
  hourlyUsage: number;
  hourlyLimit: number;
  nextHourReset: string;
  nextDayReset: string;
}

export type GetUserQuotaStatsResult =
  | { ok: true; data: UserQuotaStats }
  | { ok: false; status: number; error: string };

/**
 * Fetches active token occupancy and real-time daily/hourly quota usage for an active user.
 * Shared by GET /api/user/stats and the MCP `panic_get_quota_status` tool.
 */
export async function getUserQuotaStats(userId: string): Promise<GetUserQuotaStatsResult> {
  const prisma = getPrisma();
  const now = new Date();

  const user = await prisma.user.findFirst({
    where: { id: userId, githubId: { not: null } },
    select: { dailyQuota: true, hourlyQuota: true, lastQuotaReset: true, jwtSalt: true }
  });

  if (!user) {
    return { ok: false, status: 401, error: 'User not found or account deleted' };
  }

  const { activeCount: activeTokens } = await countActiveTokens(
    prisma,
    userId,
    now.getTime(),
    typeof user.jwtSalt === 'number' ? user.jwtSalt : undefined
  );

  const lastReset = user.lastQuotaReset || new Date(0);
  const isNewDay =
    now.getUTCFullYear() !== lastReset.getUTCFullYear() ||
    now.getUTCMonth() !== lastReset.getUTCMonth() ||
    now.getUTCDate() !== lastReset.getUTCDate();
  const isNewHour = isNewDay || now.getUTCHours() !== lastReset.getUTCHours();

  const dailyUsage = isNewDay ? 0 : (user.dailyQuota || 0);
  const hourlyUsage = isNewHour ? 0 : (user.hourlyQuota || 0);

  const nextHourReset = new Date(now);
  nextHourReset.setUTCHours(now.getUTCHours() + 1, 0, 0, 0);

  const nextDayReset = new Date(now);
  nextDayReset.setUTCDate(now.getUTCDate() + 1);
  nextDayReset.setUTCHours(0, 0, 0, 0);

  return {
    ok: true,
    data: {
      tokens: activeTokens,
      dailyUsage,
      dailyLimit: 100,
      hourlyUsage,
      hourlyLimit: 30,
      nextHourReset: nextHourReset.toISOString(),
      nextDayReset: nextDayReset.toISOString()
    }
  };
}
