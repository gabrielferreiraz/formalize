import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendToGotenberg } from "@/lib/gotenberg";
import { uploadToR2, getPublicUrl, getKeyFromUrl, deleteFromR2 } from "@/lib/r2";
import { buildTemplate } from "@/lib/templates";
import { fetchWithCache } from "@/lib/cache";
import { requestLogger, getRequestId } from "@/lib/logger";
import { applyFieldsToBasePdf, buildOverlayVars, type FieldPlacement } from "@/lib/pdf-overlay";
import { isAllowedAssetUrl, stripReservedDocumentKeys } from "@/lib/security";

export async function POST(req: NextRequest) {
  const requestId = getRequestId(req);
  const session = await getServerSession(authOptions);

  if (!session?.user.artistId || session.user.active === false) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const artistId = session.user.artistId;
  const log = requestLogger({ requestId, artistId, action: "pdf.generate" });

  let body: { type: "orcamento" | "contrato"; data: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    log.warn("invalid JSON body");
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const { type, data } = body;

  if (!type || !["orcamento", "contrato"].includes(type)) {
    log.warn({ receivedType: type }, "invalid document type");
    return NextResponse.json({ error: "type inválido" }, { status: 400 });
  }

  if (!data || typeof data !== "object") {
    log.warn("missing or invalid data field");
    return NextResponse.json({ error: "data obrigatório" }, { status: 400 });
  }

  // A assinatura pertence exclusivamente ao documento que o contratante
  // assinou na página pública. Dados carregados do histórico não podem levar
  // esse campo para um contrato novo.
  const {
    nomeAssinaturaContratante: _nomeAssinaturaContratante,
    assinaturaContratante: _assinaturaContratante,
    ...documentData
  } = data as Record<string, unknown>;

  const artist = await prisma.artist.findUnique({
    where: { id: artistId },
    select: {
      name: true,
      legalName: true,
      cnpj: true,
      logoUrl: true,
      backgroundUrl: true,
      primaryColor: true,
      secondaryColor: true,
      whatsapp: true,
      instagram: true,
      spotify: true,
      x: true,
      youtube: true,
      website: true,
      pixKey: true,
      bankInfo: true,
      address: true,
      instruments: true,
      orcamentoFontScale: true,
      contratoFontScale: true,
      orcamentoLogoScale: true,
      contratoLogoScale: true,
      orcamentoTemplate: true,
      contratoTemplate: true,
    },
  });

  if (!artist) {
    log.warn("artist not found in database");
    return NextResponse.json({ error: "Artista não encontrado" }, { status: 404 });
  }

  const t0 = Date.now();
  const isContrato = type === "contrato";
  const template = isContrato ? (artist.contratoTemplate ?? "ctr-001") : (artist.orcamentoTemplate ?? "orc-001");

  log.info({ type, template }, "pdf generation started");

  // Check if artist selected a custom PDF template (overlay flow)
  let pdfMapping: { pdfUrl: string; fields: unknown; pageCount: number } | null = null;
  if (template.startsWith("pdf:")) {
    const mappingId = template.slice(4);
    const found = await prisma.pdfTemplateMapping.findFirst({
      where: { id: mappingId, artistId },
      select: { pdfUrl: true, fields: true, pageCount: true, isActive: true },
    });
    if (found?.isActive) pdfMapping = found;
  }

  try {
    // Busca assets em paralelo (logo + background)
    log.debug({ hasLogo: !!artist.logoUrl }, "fetching assets");
    const [logoResult, backgroundResult] = await Promise.all([
      artist.logoUrl
        ? fetchWithCache(artist.logoUrl).catch((err) => {
            log.warn({ err, asset: "logoUrl" }, "asset unavailable — generating without it");
            return null;
          })
        : Promise.resolve(null),
      artist.backgroundUrl
        ? fetchWithCache(artist.backgroundUrl).catch((err) => {
            log.warn({ err, asset: "backgroundUrl" }, "asset unavailable — generating without it");
            return null;
          })
        : Promise.resolve(null),
    ]);

    const preloaded = {
      logo: logoResult ? { base64: logoResult.buffer.toString("base64"), mime: logoResult.mime } : null,
      background: backgroundResult ? { base64: backgroundResult.buffer.toString("base64"), mime: backgroundResult.mime } : null,
    };

    const artistWithOverride = {
      ...artist,
      orcamentoFontScale: type === "orcamento" ? ((documentData.fontScale as number) ?? artist.orcamentoFontScale) : artist.orcamentoFontScale,
      contratoFontScale: type === "contrato" ? ((documentData.fontScale as number) ?? artist.contratoFontScale) : artist.contratoFontScale,
      orcamentoLogoScale: type === "orcamento" ? ((documentData.logoScale as number) ?? artist.orcamentoLogoScale) : artist.orcamentoLogoScale,
      contratoLogoScale: type === "contrato" ? ((documentData.logoScale as number) ?? artist.contratoLogoScale) : artist.contratoLogoScale,
    };

    // O template visual escolhido (artist.contratoTemplate) manda no design
    // do PDF — ver comentário em lib/templates/index.ts#buildTemplate.
    const buildData = stripReservedDocumentKeys(documentData);

    let pdfBuffer: Buffer;

    if (pdfMapping) {
      // ── Overlay flow: stamp text onto artist's custom PDF ──
      log.info("using custom PDF template mapping (overlay flow)");
      if (!isAllowedAssetUrl(pdfMapping.pdfUrl)) {
        throw new Error("URL do PDF base não permitida");
      }
      const vars = buildOverlayVars(artistWithOverride as any, buildData as Record<string, any>);
      const baseRes = await fetch(pdfMapping.pdfUrl, {
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      if (!baseRes.ok) throw new Error("Falha ao baixar PDF base do template");
      const baseBuffer = Buffer.from(await baseRes.arrayBuffer());
      const overlaid = await applyFieldsToBasePdf(
        baseBuffer,
        vars,
        (pdfMapping.fields as unknown as FieldPlacement[]) ?? []
      );
      pdfBuffer = Buffer.from(overlaid);
    } else {
      // ── Standard flow: HTML → Gotenberg (A4) ──
      log.debug({ template }, "building HTML template");
      const html = await buildTemplate(type, artistWithOverride, buildData, undefined, preloaded);

      const tGotenberg = Date.now();
      log.debug("sending to Gotenberg");

      try {
        pdfBuffer = await sendToGotenberg(html);
      } catch (err) {
        log.error({ err, durationMs: Date.now() - tGotenberg }, "Gotenberg conversion failed");
        throw err;
      }

      log.info({ durationMs: Date.now() - tGotenberg }, "Gotenberg conversion completed");
    }

    const d = documentData as Record<string, string>;
    const docType = isContrato ? "CONTRACT" : "BUDGET";
    const title = `${isContrato ? "Contrato" : "Orçamento"} — ${d.contratante || d.contratanteNome || ""}`.trim();

    const tUpload = Date.now();

    // Step 1: Create DB record first to obtain a stable unique ID.
    // This prevents filename collisions in R2 and gives us a rollback target.
    let docRecord: { id: string };
    try {
      docRecord = await prisma.document.create({
        data: { artistId, type: docType, title, data: documentData as object },
        select: { id: true },
      });
    } catch (err) {
      log.error({ err, docType, durationMs: Date.now() - tUpload }, "database record creation failed");
      throw err;
    }

    // Step 2: Key uses document ID + high-entropy random suffix — non-enumerable & collision-free.
    const randSuffix = crypto.randomBytes(12).toString("hex");
    const key = `documents/${artistId}/${docRecord.id}-${randSuffix}.pdf`;
    const pdfUrl = getPublicUrl(key);

    log.debug({ key, docType, docId: docRecord.id }, "uploading PDF to R2");

    // Step 3: Upload to R2. On failure, roll back the DB record so no orphan exists.
    try {
      await uploadToR2(key, pdfBuffer, "application/pdf");
    } catch (err) {
      log.error({ err, key, docType, durationMs: Date.now() - tUpload }, "R2 upload failed — rolling back DB record");
      await prisma.document.delete({ where: { id: docRecord.id } }).catch((deleteErr) =>
        log.error({ deleteErr, docId: docRecord.id }, "failed to rollback DB record after R2 failure")
      );
      throw err;
    }

    // Step 4: Persist the confirmed pdfUrl into the record. Roll back R2 on failure.
    try {
      await prisma.document.update({
        where: { id: docRecord.id },
        data: { pdfUrl },
      });
    } catch (err) {
      await deleteFromR2(key).catch((r2Err) =>
        log.error({ r2Err, key }, "failed to rollback R2 object after DB update failure")
      );
      throw err;
    }

    const document = docRecord;

    log.info({
      documentId: document.id,
      docType,
      uploadDurationMs: Date.now() - tUpload,
      totalDurationMs: Date.now() - t0,
    }, "pdf generation completed");

    // Rotatividade de PDFs no R2: BUDGET=10, CONTRACT=5 — fire and forget
    const PDF_LIMITS: Record<string, number> = { BUDGET: 10, CONTRACT: 5 };
    const pdfLimit = PDF_LIMITS[docType];
    prisma.document
      .findMany({
        where: { artistId, type: docType, pdfUrl: { not: null } },
        orderBy: { createdAt: "asc" },
        select: { id: true, pdfUrl: true },
      })
      .then(async (docsWithPdf) => {
        const excess = docsWithPdf.length - pdfLimit;
        if (excess <= 0) return;
        const toClean = docsWithPdf.slice(0, excess);
        log.debug({ count: toClean.length, docType }, "rotating old PDFs from R2");
        await Promise.all([
          ...toClean.map((doc) =>
            deleteFromR2(getKeyFromUrl(doc.pdfUrl!)).catch((err) =>
              log.error({ err, pdfUrl: doc.pdfUrl }, "R2 rotation delete failed")
            )
          ),
          prisma.document.updateMany({
            where: { id: { in: toClean.map((d) => d.id) } },
            data: { pdfUrl: null },
          }),
        ]);
      })
      .catch((err) => log.error({ err, docType }, "pdf rotation background job failed"));

    return NextResponse.json({ pdfUrl, documentId: document.id });
  } catch (err) {
    log.error({
      err,
      type,
      template,
      durationMs: Date.now() - t0,
    }, "pdf generation failed");
    return NextResponse.json({ error: "Erro ao gerar documento PDF" }, { status: 500 });
  }
}
