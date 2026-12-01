import { NextResponse } from 'next/server';
import { authenticateApiKey } from '@/lib/apiKey';
import { extractEdgeMetadata, revokeChaosTokenForUser } from '@/lib/services/chaosTokens';

export async function DELETE(
  req: Request,
  props: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateApiKey(req.headers.get('authorization'));
    if (!user) {
      return NextResponse.json({
        error: 'UNAUTHORIZED',
        message: 'Valid API key required in Authorization: Bearer pd_live_...'
      }, { status: 401 });
    }

    const { id } = await props.params;
    const result = await revokeChaosTokenForUser(user.id, id, extractEdgeMetadata(req.headers));
    if (!result.ok) {
      return NextResponse.json({ error: result.error, message: result.message }, { status: result.status });
    }

    return NextResponse.json(result.data);
  } catch (error) {
    console.error('Agent Revoke Token Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
