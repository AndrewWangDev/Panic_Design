import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getPrisma } from '@/lib/prisma';
import { listWebChaosTokensForUser } from '@/lib/services/chaosTokens';


export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const prisma = getPrisma();

    const activeUser = await prisma.user.findFirst({
      where: { id: session.user.id, githubId: { not: null } }
    });
    if (!activeUser) {
      return NextResponse.json({ error: 'Unauthorized: Account deleted' }, { status: 401 });
    }

    const tokens = await listWebChaosTokensForUser(
      session.user.id,
      typeof activeUser.jwtSalt === 'number' ? activeUser.jwtSalt : undefined
    );
    return NextResponse.json({ tokens });
  } catch (error) {
    console.error('Fetch Tokens Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
