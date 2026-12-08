import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isAllowedAssetUrl, sanitizeHexColor } from "@/lib/security";
import { invalidatePreviewHtmlCache } from "@/lib/templates/preview-data";

export async function GET() {
  const session = await getServerSession(authOptions);
  logger.debug({ hasSession: !!session, artistId: session?.user.artistId, userId: session?.user.id, action: "api.artist.me.GET" }, "GET /api/artist/me — session check");
  if (!session?.user.artistId) {
    logger.warn({ hasSession: !!session, userId: session?.user.id, action: "api.artist.me.GET" }, "GET /api/artist/me — unauthorized (no artistId in session)");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const artist = await prisma.artist.findUnique({
    where: { id: session.user.artistId },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      backgroundUrl: true,
      primaryColor: true,
      secondaryColor: true,
      whatsapp: true,
      email: true,
      instagram: true,
      spotify: true,
      x: true,
      youtube: true,
      website: true,
      legalName: true,
      cnpj: true,
      instruments: true,
      address: true,
      bankInfo: true,
      pixKey: true,
      orcamentoFontScale: true,
      contratoFontScale: true,
      orcamentoLogoScale: true,
      contratoLogoScale: true,
      orcamentoTemplate: true,
      contratoTemplate: true,
      onboardingDone: true,
      categoria: true,
    },
  });

  logger.debug({ artistId: session.user.artistId, found: !!artist, onboardingDone: artist?.onboardingDone, action: "api.artist.me.GET" }, "GET /api/artist/me — db result");
  if (!artist) return NextResponse.json({ error: "Artista não encontrado" }, { status: 404 });
  return NextResponse.json(artist);
}

const ALLOWED_FIELDS = [
  "name",
  "logoUrl", "backgroundUrl",
  "whatsapp", "email", "instagram", "spotify", "x", "youtube", "website",
  "legalName", "cnpj", "instruments",
  "address", "bankInfo", "pixKey",
  "primaryColor", "secondaryColor",
  "orcamentoFontScale", "contratoFontScale",
  "orcamentoLogoScale", "contratoLogoScale",
  "orcamentoTemplate", "contratoTemplate",
  "onboardingDone",
  "categoria",
] as const;

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  logger.debug({ hasSession: !!session, artistId: session?.user.artistId, userId: session?.user.id, action: "api.artist.me.PUT" }, "PUT /api/artist/me — session check");
  if (!session?.user.artistId) {
    logger.warn({ hasSession: !!session, userId: session?.user.id, action: "api.artist.me.PUT" }, "PUT /api/artist/me — unauthorized");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Payload inválido" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  logger.debug({ artistId: session.user.artistId, bodyKeys: Object.keys(body), action: "api.artist.me.PUT" }, "PUT /api/artist/me — body keys received");

  const update: Record<string, unknown> = {};
  for (const field of ALLOWED_FIELDS) {
    if (field in body) {
      const val = body[field];
      if (field === "logoUrl" || field === "backgroundUrl") {
        if (val === null || val === "") {
          update[field] = null;
        } else if (typeof val === "string" && isAllowedAssetUrl(val)) {
          update[field] = val;
        } else {
          return NextResponse.json({ error: `URL inválida para ${field}` }, { status: 400 });
        }
      } else if (field === "primaryColor" || field === "secondaryColor") {
        const fallback = field === "primaryColor" ? "#000000" : "#ffffff";
        const sanitized = sanitizeHexColor(val, "");
        if (!sanitized) {
          return NextResponse.json({ error: `Cor inválida para ${field}` }, { status: 400 });
        }
        update[field] = sanitized || fallback;
      } else if (
        field === "orcamentoFontScale" ||
        field === "contratoFontScale" ||
        field === "orcamentoLogoScale" ||
        field === "contratoLogoScale"
      ) {
        const num = Number(val);
        if (!Number.isFinite(num) || num < 50 || num > 200) {
          return NextResponse.json({ error: `Escala inválida para ${field}` }, { status: 400 });
        }
        update[field] = Math.round(num);
      } else if (
        (field === "address" || field === "bankInfo") &&
        typeof val === "object" &&
        val !== null
      ) {
        update[field] = val;
      } else {
        update[field] = val;
      }
    }
  }

  if (Object.keys(update).length === 0) {
    logger.warn({ artistId: session.user.artistId, bodyKeys: Object.keys(body), action: "api.artist.me.PUT" }, "PUT /api/artist/me — no valid fields in body");
    return NextResponse.json({ error: "Nenhum campo válido" }, { status: 400 });
  }

  logger.debug({ artistId: session.user.artistId, updateFields: Object.keys(update), action: "api.artist.me.PUT" }, "PUT /api/artist/me — writing to DB");

  const artist = await prisma.artist.update({
    where: { id: session.user.artistId },
    data: update,
    select: { id: true },
  });

  invalidatePreviewHtmlCache(session.user.artistId);

  logger.debug({ artistId: session.user.artistId, id: artist.id, action: "api.artist.me.PUT" }, "PUT /api/artist/me — success");
  return NextResponse.json({ ok: true, id: artist.id, artist });
}

// Keep PATCH for backwards compat with existing config page
export async function PATCH(req: NextRequest) {
  return PUT(req);
}
