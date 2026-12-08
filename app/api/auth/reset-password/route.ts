import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hash } from "bcryptjs";
import { requestLogger, getRequestId } from "@/lib/logger";
import { BCRYPT_COST } from "@/lib/password";

// Bounded in-memory rate limit: 10 requests per IP per 15 min
const ipMap = new Map<string, { count: number; resetAt: number }>();
function rateLimit(ip: string): boolean {
  const now = Date.now();
  if (ipMap.size > 1000) {
    ipMap.forEach((v, k) => {
      if (v.resetAt < now) ipMap.delete(k);
    });
  }
  const entry = ipMap.get(ip);
  if (!entry || entry.resetAt < now) {
    ipMap.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count++;
  return true;
}

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!rateLimit(ip)) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  const token = req.nextUrl.searchParams.get("token");
  if (!token || token.length > 128) {
    return NextResponse.json({ error: "Token inválido" }, { status: 400 });
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { token } });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return NextResponse.json({ error: "Link expirado ou inválido" }, { status: 400 });
  }

  return NextResponse.json({ email: record.email });
}

export async function POST(req: NextRequest) {
  const requestId = getRequestId(req);
  const log = requestLogger({ requestId, action: "auth.resetPassword" });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!rateLimit(ip)) {
    return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  }

  let body: { token?: unknown; newPassword?: unknown };
  try {
    body = await req.json();
  } catch {
    log.warn("invalid JSON body");
    return NextResponse.json({ error: "Requisição inválida" }, { status: 400 });
  }

  const { token, newPassword } = body;

  if (
    typeof token !== "string" ||
    !token ||
    token.length > 128 ||
    typeof newPassword !== "string" ||
    newPassword.length < 6 ||
    newPassword.length > 72
  ) {
    log.warn({ hasToken: typeof token === "string" && !!token }, "invalid reset-password payload");
    return NextResponse.json({ error: "Dados inválidos (senha deve ter entre 6 e 72 caracteres)" }, { status: 400 });
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { token } });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    log.warn({ tokenExpired: !!record?.expiresAt && record.expiresAt < new Date(), tokenUsed: !!record?.usedAt }, "invalid or expired reset token");
    return NextResponse.json({ error: "Link expirado ou inválido" }, { status: 400 });
  }

  const user = await prisma.user.findFirst({
    where: { email: record.email },
    select: { id: true },
  });

  if (!user) {
    log.error({ action: "auth.resetPassword" }, "user not found for valid reset token — data inconsistency");
    return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
  }

  try {
    const hashed = await hash(newPassword, BCRYPT_COST);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: hashed, forcePasswordChange: false },
      }),
      prisma.passwordResetToken.update({
        where: { token },
        data: { usedAt: new Date() },
      }),
    ]);

    log.info({ userId: user.id }, "password reset completed");
    return NextResponse.json({ ok: true });
  } catch (err) {
    log.error({ err, userId: user.id }, "password reset transaction failed");
    return NextResponse.json({ error: "Erro ao redefinir senha. Tente novamente." }, { status: 500 });
  }
}
