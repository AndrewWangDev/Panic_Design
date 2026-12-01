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

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, message: result.message },
        { status: result.status, headers: { 'Retry-After': String(result.retryAfterSeconds) } }
      );
    }

    return NextResponse.json(result.data);
  } catch (error) {
    console.error('Fetch Audit Logs Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
