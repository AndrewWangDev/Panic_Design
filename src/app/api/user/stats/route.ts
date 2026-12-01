import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { authenticateApiKey } from '@/lib/apiKey';
import { getUserQuotaStats } from '@/lib/services/userStats';

export async function GET(req: Request) {
  try {
    let userId: string | null = null;

    const session = await auth();
    if (session?.user?.id) {
      userId = session.user.id;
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

    const result = await getUserQuotaStats(userId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(result.data);
  } catch (error) {
    console.error('Fetch Stats Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
