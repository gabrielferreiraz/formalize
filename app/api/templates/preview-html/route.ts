import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolvePreviewHtml } from "@/lib/templates/preview-data";
import { ORCAMENTO_TEMPLATES, CONTRATO_TEMPLATES } from "@/lib/templates/registry";
import { PREVIEW_HTML_CSP } from "@/lib/security";

const VALID_ORC_IDS = new Set(ORCAMENTO_TEMPLATES.map((t) => t.id));
const VALID_CTR_IDS = new Set(CONTRATO_TEMPLATES.map((t) => t.id));

/**
 * Igual a /api/templates/preview, mas devolve o HTML direto — sem Gotenberg,
 * sem PDF. Usado pelo preview web do onboarding e de /admin/templates.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user.artistId || session.user.active === false) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const templateId = searchParams.get("id");
  const type = searchParams.get("type") as "orcamento" | "contrato" | null;

  if (!templateId || !type || !["orcamento", "contrato"].includes(type)) {
    return NextResponse.json({ error: "id e type obrigatórios" }, { status: 400 });
  }

  const validSet = type === "orcamento" ? VALID_ORC_IDS : VALID_CTR_IDS;
  if (!validSet.has(templateId)) {
    return NextResponse.json({ error: "Template inválido" }, { status: 400 });
  }

  const html = await resolvePreviewHtml(session.user.artistId, templateId, type);
  if (!html) {
    return NextResponse.json({ error: "Artista não encontrado" }, { status: 404 });
  }

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": PREVIEW_HTML_CSP,
    },
  });
}
