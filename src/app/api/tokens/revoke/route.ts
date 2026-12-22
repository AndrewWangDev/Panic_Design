import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getPrisma } from '@/lib/prisma';
import { validateSameOrigin } from '@/lib/security';

export async function POST(req: Request) {
  try {
    if (!validateSameOrigin(req)) {
      return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return NextResponse.json({ error: 'Content-Type must be application/json' }, { status: 415 });
    }

    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: { id?: unknown };
    try {
      body = (await req.json()) as { id?: unknown };
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }
    const rawId = body && typeof body === 'object' ? body.id : undefined;

    if (!rawId || typeof rawId !== 'string' || rawId.trim().length === 0) {
      return NextResponse.json({ error: 'Token ID is required and must be a non-empty string' }, { status: 400 });
    }
    const id = rawId.trim();

    const prisma = getPrisma();

    // Verify active, non-deleted user
    const user = await prisma.user.findFirst({
      where: { id: session.user.id, githubId: { not: null } }
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found or account deleted' }, { status: 401 });
    }

    // Verify token ownership
    const token = await prisma.token.findUnique({
      where: { id }
    });

    if (!token || token.userId !== session.user.id) {
      return NextResponse.json({ error: 'Not found or unauthorized' }, { status: 404 });
    }

    // Guard against duplicate revocation logs
    if (token.isRevoked) {
      return NextResponse.json({ success: true, message: 'Token is already revoked' });
    }

    // Update token
    await prisma.token.update({
      where: { id },
      data: { isRevoked: true }
    });

    // Record Audit Log (Token Revocation via Web Dashboard)
    const rayHeader = req.headers.get('cf-ray') || '';
    const rayColo = rayHeader.includes('-') ? rayHeader.split('-')[1]?.toUpperCase() : null;
    const colo = rayColo || req.headers.get('cf-ipcountry') || 'EDGE';

    await prisma.chaosLog.create({
      data: {
        userId: session.user.id,
        targetUrl: token.targetHost,
        injectedFault: 'TOKEN_REVOKED',
        source: 'WEB_DASHBOARD',
        tokenId: token.id,
        tokenHint: token.tokenHint,
        edgeColo: colo,
        statusCode: 200,
        rayId: rayHeader || undefined
      }
    }).catch(err => console.error('Failed to log web revocation audit:', err));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Revoke Token Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
