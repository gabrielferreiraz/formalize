import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { compare, hash } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { BCRYPT_COST, getBcryptCost } from "@/lib/password";
import { findUserByEmail, normalizeEmail } from "@/lib/user-email";

// Rate limiting — simple in-memory store (replace with Redis when scaling horizontally)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

// Purge expired entries every 30 minutes to prevent unbounded memory growth.
// In serverless environments each instance is short-lived so this rarely fires,
// but in long-running Node processes it prevents the map from growing forever.
setInterval(() => {
  const now = Date.now();
  loginAttempts.forEach((entry, key) => {
    if (entry.resetAt < now) loginAttempts.delete(key);
  });
}, 30 * 60 * 1000);

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);

  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }

  if (entry.count >= 10) return false;

  entry.count += 1;
  return true;
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,   // 30 dias
    updateAge: 24 * 60 * 60,     // renova o cookie a cada 24h de uso ativo
  },

  providers: [
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [GoogleProvider({
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        })]
      : []),

    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Senha", type: "password" },
      },

      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null;

        const fwd = (req as any)?.headers?.["x-forwarded-for"];
        const ip = (typeof fwd === "string" ? fwd.split(",")[0]?.trim() : null) ?? "unknown";
        const ipKey = `ip:${ip}`;
        const emailKey = `email:${normalizeEmail(credentials.email)}`;

        if (!checkRateLimit(ipKey) || !checkRateLimit(emailKey)) {
          logger.warn({ ip, action: "auth.login" }, "login rate limit exceeded");
          throw new Error("Muitas tentativas. Tente novamente em 15 minutos.");
        }

        const user = await findUserByEmail(credentials.email);

        if (!user) {
          logger.info({ ip, action: "auth.login" }, "login failed — user not found");
          return null;
        }

        const passwordMatch = await compare(credentials.password, user.password);
        if (!passwordMatch) {
          logger.info({ ip, userId: user.id, action: "auth.login" }, "login failed — wrong password");
          return null;
        }

        // Transparent rehash: this user's hash may still carry an older, slower
        // cost factor. Now that we have the plaintext, migrate it to the current
        // cost so every login after this one is fast too (see lib/password.ts).
        const currentCost = getBcryptCost(user.password);
        if (currentCost !== null && currentCost > BCRYPT_COST) {
          const rehashed = await hash(credentials.password, BCRYPT_COST);
          await prisma.user
            .update({ where: { id: user.id }, data: { password: rehashed } })
            .catch((err) =>
              logger.error({ err, userId: user.id, action: "auth.rehash" }, "failed to rehash password on login")
            );
        }

        if (!user.active) {
          logger.warn({ userId: user.id, action: "auth.login" }, "login rejected — account deactivated");
          throw new Error("Esta conta foi desativada.");
        }

        if (user.role === "ARTIST_ADMIN" && user.artistId) {
          const artist = await prisma.artist.findUnique({
            where: { id: user.artistId },
            select: { status: true },
          });
          if (artist?.status !== "ACTIVE") {
            logger.warn({ userId: user.id, artistId: user.artistId, artistStatus: artist?.status, action: "auth.login" }, "login rejected — artist suspended");
            throw new Error("Esta conta está suspensa ou cancelada.");
          }
        }

        logger.info({ userId: user.id, role: user.role, artistId: user.artistId, action: "auth.login" }, "login successful");

        return {
          id: user.id,
          email: user.email,
          name: user.name ?? "",
          role: user.role,
          artistId: user.artistId ?? null,
          forcePasswordChange: user.forcePasswordChange,
        };
      },
    }),
  ],

  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider === "google") {
        const email = profile?.email;
        const emailVerified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
        if (!email || emailVerified === false) return false;

        const dbUser = await findUserByEmail(email);

        if (!dbUser) return "/login?error=not_registered";
        if (!dbUser.active) return "/login?error=suspended";
        if (dbUser.artistId) {
          const artist = await prisma.artist.findUnique({
            where: { id: dbUser.artistId },
            select: { status: true },
          });
          if (artist?.status !== "ACTIVE") return "/login?error=suspended";
        }

        return true;
      }
      return true;
    },

    async jwt({ token, user, account }) {
      // Login via credentials — user já vem com role e artistId
      if (user && account?.provider === "credentials") {
        logger.debug(
          { userId: user.id, role: user.role, artistId: user.artistId, action: "auth.jwt" },
          "jwt: credentials login — building token"
        );
        token.id = user.id;
        token.role = user.role;
        token.artistId = user.artistId ?? null;
        token.forcePasswordChange = (user as any).forcePasswordChange ?? false;
        token.active = true;
        token.validatedAt = Date.now();
        return token;
      }

      // Login via Google — busca o usuário no banco pelo email
      if (account?.provider === "google" && token.email) {
        const dbUser = await findUserByEmail(token.email);
        logger.debug(
          { found: !!dbUser, userId: dbUser?.id, role: dbUser?.role, action: "auth.jwt" },
          "jwt: google login — db lookup"
        );
        if (dbUser) {
          token.id = dbUser.id;
          token.role = dbUser.role;
          token.artistId = dbUser.artistId ?? null;
          token.forcePasswordChange = dbUser.forcePasswordChange;
          token.active = true;
          token.validatedAt = Date.now();
        }
        return token;
      }

      // Renovação de token — re-valida conta no banco a cada 5 minutos.
      // jwt callback tem write access ao token; session callback não.
      const validatedAt = token.validatedAt ?? 0;
      const tokenAgeMs = Date.now() - validatedAt;
      if (token.id && tokenAgeMs > 5 * 60 * 1000) {
        logger.debug(
          { tokenAgeMs, action: "auth.jwt" },
          "jwt: token renewal — re-validating with DB"
        );
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: { active: true, forcePasswordChange: true },
          });
          if (!dbUser || !dbUser.active) {
            logger.warn({ dbFound: !!dbUser, dbActive: dbUser?.active, action: "auth.jwt" }, "jwt: renewal — user inactive/not found, revoking token");
            token.active = false;
            token.artistId = null;
            if (token.role === "SUPER_ADMIN") token.role = "";
            token.validatedAt = Date.now();
            return token;
          }
          token.forcePasswordChange = dbUser.forcePasswordChange;
          if (token.artistId) {
            const artist = await prisma.artist.findUnique({
              where: { id: token.artistId as string },
              select: { status: true },
            });
            logger.debug({ artistStatus: artist?.status, action: "auth.jwt" }, "jwt: renewal — artist status check");
            if (artist?.status !== "ACTIVE") {
              logger.warn({ artistStatus: artist?.status, action: "auth.jwt" }, "jwt: renewal — artist suspended, revoking token");
              token.active = false;
              token.artistId = null;
              token.validatedAt = Date.now();
              return token;
            }
          }
          token.active = true;
          token.validatedAt = Date.now();
          logger.debug({ action: "auth.jwt" }, "jwt: renewal — token revalidated OK");
        } catch (err) {
          logger.error({ err, action: "auth.jwt" }, "jwt: renewal — DB error, failing open");
          // On transient DB error, fail open — don't lock out users due to infrastructure issues
        }
      } else {
        logger.debug(
          { action: "auth.jwt" },
          "jwt: pass-through — token still fresh"
        );
      }

      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.artistId = (token.artistId as string) ?? null;
        session.user.forcePasswordChange = (token.forcePasswordChange as boolean) ?? false;
        session.user.active = (token.active as boolean) ?? true;
      }
      logger.debug(
        { userId: session.user?.id, role: session.user?.role, action: "auth.session" },
        "session callback — session built"
      );
      return session;
    },
  },

  pages: {
    signIn: "/login",
    error: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
};

// ── Augment next-auth types ──────────────────────────────────────────────────
declare module "next-auth" {
  interface User {
    role: string;
    artistId: string | null;
  }
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      role: string;
      artistId: string | null;
      forcePasswordChange: boolean;
      active: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: string;
    artistId: string | null;
    forcePasswordChange: boolean;
    active: boolean;
    validatedAt?: number;
  }
}
