import NextAuth from "next-auth"
import GitHub from "next-auth/providers/github"
import { cookies } from "next/headers"
import { getPrisma } from "@/lib/prisma"
import { getCloudflareContext } from "@opennextjs/cloudflare"
import {
  TURNSTILE_PROOF_COOKIE_NAME,
  verifyTurnstileProofToken,
} from "@/lib/turnstileProof"

let cachedAuth: ReturnType<typeof NextAuth> | null = null;

function getAuthInstance() {
  if (cachedAuth) return cachedAuth;

  let env: Record<string, string | undefined> = process.env;
  try {
    env = (getCloudflareContext().env as unknown as Record<string, string | undefined>) || process.env;
  } catch {
    // Fallback to process.env if not in Cloudflare context
  }

  const processEnv = process["env"] || {};

  cachedAuth = NextAuth({
    logger: {
      error(error) {
        console.error("[NextAuth Error]", error);
      }
    },
    trustHost: true,
    secret: processEnv.AUTH_SECRET || env.AUTH_SECRET,
    providers: [
      GitHub({
        clientId: processEnv.AUTH_CLIENT_ID || env.AUTH_CLIENT_ID,
        clientSecret: processEnv.AUTH_CLIENT_SECRET || env.AUTH_CLIENT_SECRET,
      })
    ],
    callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "github") {
        if (!profile?.id) return false;

        // Enforce server-verified Turnstile HMAC proof cookie in production (Fail-Closed PD-SEC-03 / PD-INFO-04)
        const turnstileSecret = processEnv.TURNSTILE_SECRET_KEY || env.TURNSTILE_SECRET_KEY;
        const proofSecret = processEnv.AUTH_SECRET || env.AUTH_SECRET;
        if (process.env.NODE_ENV === "production") {
          if (!turnstileSecret || !proofSecret) {
            console.error("[NextAuth Security] TURNSTILE_SECRET_KEY or AUTH_SECRET missing in production. Rejecting sign-in (Fail-Closed).");
            return "/?error=TurnstileRequired";
          }
          let proofCookie: string | undefined;
          try {
            const cookieStore = await cookies();
            proofCookie = cookieStore.get(TURNSTILE_PROOF_COOKIE_NAME)?.value;
          } catch {
            proofCookie = undefined;
          }
          const hasValidProof = await verifyTurnstileProofToken(proofCookie, proofSecret);
          if (!hasValidProof) {
            return "/?error=TurnstileRequired";
          }
          try {
            const cookieStore = await cookies();
            cookieStore.delete(TURNSTILE_PROOF_COOKIE_NAME);
          } catch {
            // Ignore read-only cookie store outside mutable response contexts
          }
        }
        
        const githubId = Number(profile.id);
        const login = profile.login as string;
        
        const prisma = getPrisma();

        const existingUser = await prisma.user.findUnique({
          where: { githubId }
        });

        if (!existingUser) {
          const totalUsers = await prisma.user.count({ where: { githubId: { not: null } } });
          if (totalUsers >= 100) {
            return "/?error=EnrollmentFull";
          }
        }

        try {
          await prisma.user.upsert({
            where: { githubId },
            update: {
              username: login,
              email: user.email,
              avatarUrl: user.image,
            },
            create: {
              githubId,
              username: login,
              email: user.email,
              avatarUrl: user.image,
            }
          });
        } catch (upsertErr: unknown) {
          const prismaErr = (upsertErr && typeof upsertErr === 'object' ? upsertErr : null) as {
            code?: string;
            message?: string;
          } | null;
          // Gracefully handle P2002 email unique constraint collision without failing login
          if (prismaErr?.code === 'P2002' || String(prismaErr?.message || '').includes('Unique constraint')) {
            console.warn('[NextAuth] Email unique constraint collision in signIn upsert, falling back safely:', upsertErr);
            await prisma.user.upsert({
              where: { githubId },
              update: {
                username: login,
                avatarUrl: user.image,
              },
              create: {
                githubId,
                username: login,
                email: user.email ? `gh_${githubId}_${user.email}` : null,
                avatarUrl: user.image,
              }
            });
          } else {
            throw upsertErr;
          }
        }

        // Post-enrollment cap enforcement against TOCTOU race conditions to guarantee max 100 users (PD-AUTH-01)
        if (!existingUser) {
          const postCount = await prisma.user.count({ where: { githubId: { not: null } } });
          if (postCount > 100) {
            await prisma.user.delete({ where: { githubId } }).catch(() => {});
            return "/?error=EnrollmentFull";
          }
        }
        return true;
      }
      return true;
    },
    async jwt({ token, account, profile }) {
      if (account && profile) {
        const prisma = getPrisma();
        const dbUser = await prisma.user.findUnique({ 
          where: { githubId: Number(profile.id) } 
        });
        
        if (dbUser) {
          token.internalId = dbUser.id;
          token.jwtSalt = dbUser.jwtSalt;
          token.githubUsername = profile.login;
          token.avatarUrl = dbUser.avatarUrl;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (token?.internalId) {
        session.user.id = token.internalId as string;
        // @ts-expect-error Custom session properties
        session.user.jwtSalt = token.jwtSalt as number;
        // @ts-expect-error Custom session properties
        session.user.username = token.githubUsername as string;
        // @ts-expect-error Custom session properties
        session.user.avatarUrl = token.avatarUrl as string;
      }
      return session;
    }
  }
  });

  return cachedAuth;
}

type AuthResult = ReturnType<typeof NextAuth>;
type AuthHandlers = AuthResult["handlers"];
export const handlers: AuthHandlers = {
  GET: (req) => getAuthInstance().handlers.GET(req),
  POST: (req) => getAuthInstance().handlers.POST(req),
};
export const signIn: AuthResult["signIn"] = ((...args: unknown[]) =>
  Reflect.apply(getAuthInstance().signIn as (...a: unknown[]) => unknown, undefined, args)) as AuthResult["signIn"];
export const signOut: AuthResult["signOut"] = ((...args: unknown[]) =>
  Reflect.apply(getAuthInstance().signOut as (...a: unknown[]) => unknown, undefined, args)) as AuthResult["signOut"];
export const auth: AuthResult["auth"] = ((...args: unknown[]) =>
  Reflect.apply(getAuthInstance().auth as (...a: unknown[]) => unknown, undefined, args)) as AuthResult["auth"];



