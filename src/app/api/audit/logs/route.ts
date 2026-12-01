import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { authenticateApiKey } from '@/lib/apiKey';
import { getPrisma } from '@/lib/prisma';
import { queryAuditLogsForUser } from '@/lib/services/auditLogs';

export async function GET(req: Request) {
  try {
    let userId: string | null = null;

    // Dual-Auth: Check Web session first, then API Key
    const session = await auth();
    if (session?.user?.id) {
      const prisma = getPrisma();
      const activeUser = await prisma.user.findFirst({
        where: { id: session.user.id, githubId: { not: null } }
      });
      if (activeUser) {
        userId = activeUser.id;
      }
    }
    if (!userId) {
      const apiKeyUser = await authenticateApiKey(req.headers.get('authorization'));
      if (apiKeyUser) {
        userId = apiKeyUser.id;
      }
    }

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Enforces rate limiting (max 30 req/min per user) to safeguard D1 read capacity.
    const { checkRateLimit } = await import('@/lib/rateLimit');
    const rateCheck = checkRateLimit(`audit-logs:${userId}`, 30, 60000);
    if (!rateCheck.allowed) {
      return NextResponse.json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many audit log requests. Please limit polling interval.'
      }, {
        status: 429,
        headers: { 'Retry-After': '2' }
      });
    }

    const { searchParams } = new URL(req.url);
    const rawPage = parseInt(searchParams.get('page') || '', 10);
    const rawLimit = parseInt(searchParams.get('limit') || '', 10);

    const result = await queryAuditLogsForUser({
      userId,
      page: Number.isFinite(rawPage) ? rawPage : 1,
      limit: Number.isFinite(rawLimit) ? rawLimit : 25,
      source: searchParams.get('source'),
      fault: searchParams.get('fault'),
      target: searchParams.get('target')
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Fetch Audit Logs Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
