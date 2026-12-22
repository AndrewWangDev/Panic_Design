import { auth } from "@/auth";
import { clearAuthSessionCookies } from "@/lib/authCookies";
import { deleteUserAccountAtomic } from "@/lib/d1Atomic";
import { getPrisma } from "@/lib/prisma";
import { validateSameOrigin } from "@/lib/security";
import { NextResponse } from "next/server";


export async function POST(req: Request) {
  try {
    if (!validateSameOrigin(req)) {
      return NextResponse.json({ error: "Forbidden: Cross-Origin Request Blocked" }, { status: 403 });
    }

    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const prisma = getPrisma();

    // Atomically anonymize active user, rotate jwtSalt, clear API keys, and revoke all active tokens in one D1 batch.
    const { deleted } = await deleteUserAccountAtomic(prisma, userId);
    if (!deleted) {
      const response = NextResponse.json({ error: "Unauthorized: Account already deleted" }, { status: 401 });
      clearAuthSessionCookies(req, response);
      return response;
    }

    const response = NextResponse.json({ success: true });
    clearAuthSessionCookies(req, response);
    return response;
  } catch (err) {
    console.error('Delete account error:', err);
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }
}
