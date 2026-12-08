import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "@/lib/password";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.active === false) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const { currentPassword, newPassword } = body;

  if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 72) {
    return NextResponse.json(
      { error: "A nova senha deve ter entre 6 e 72 caracteres" },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user || !user.active) {
    return NextResponse.json({ error: "Usuário não encontrado ou inativo" }, { status: 403 });
  }

  // Always check DB flag, never stale JWT claim
  if (!user.forcePasswordChange) {
    if (typeof currentPassword !== "string" || !currentPassword) {
      return NextResponse.json({ error: "Senha atual obrigatória" }, { status: 400 });
    }
    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return NextResponse.json({ error: "Senha atual incorreta" }, { status: 400 });
    }
  }

  const hashed = await bcrypt.hash(newPassword, BCRYPT_COST);

  await prisma.user.update({
    where: { id: user.id },
    data: { password: hashed, forcePasswordChange: false },
  });

  return NextResponse.json({ ok: true });
}
