import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "@/lib/password";
import { findUserByEmail, normalizeEmail } from "@/lib/user-email";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const artists = await prisma.artist.findMany({
    include: {
      _count: { select: { documents: true, users: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(artists);
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (session?.user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const { name, email, password, primaryColor } = body;

  if (!name || !email || !password) {
    return NextResponse.json({ error: "Campos obrigatórios faltando" }, { status: 400 });
  }

  if (await findUserByEmail(email)) {
    return NextResponse.json({ error: "E-mail já cadastrado" }, { status: 409 });
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

  try {
    const artist = await prisma.artist.create({
      data: {
        name,
        primaryColor: primaryColor || "#000000",
        users: {
          create: {
            email: normalizeEmail(email),
            password: hashedPassword,
            name: `${name} Admin`,
            role: "ARTIST_ADMIN",
          },
        },
      },
    });

    return NextResponse.json(artist);
  } catch (error) {
    logger.error({ err: error, action: "super.artist.create" }, "failed to create artist");
    return NextResponse.json({ error: "Erro interno ao criar artista" }, { status: 500 });
  }
}
