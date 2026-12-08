import crypto from "crypto";
import { escapeHtml, formatData, valorPorExtenso } from "@/lib/templates/utils";
import type { ArtistTemplateData, AssetResult } from "@/lib/templates/types";
import { clausulasDoContrato } from "@/lib/templates/contrato/clauses";
import { contratanteSignatureHtml } from "@/lib/templates/contrato/signature";

type ArtistData = ArtistTemplateData & Record<string, any>;

export async function buildCtr001(
  artist: ArtistData,
  data: Record<string, any>,
  _pageSize?: { width: string; height: string },
  logo?: AssetResult | null,
): Promise<string> {
  const d = data;
  const primaryColor = artist.primaryColor || "#E8A045";
  const addr = (artist.address as any) || {};
  const bank = (artist.bankInfo as any) || {};
  const logoMime = logo?.mime || "image/png";
  const logoBase64 = logo?.base64 || "";
  const logoScale = Number(artist.contratoLogoScale) || 100;
  const logoH = Math.round(50 * logoScale / 100);
  const fontScale = (artist.contratoFontScale || 100) / 100;
  const fs = fontScale;

  const valorCache = (parseFloat(d.cache) || 0) / 100;
  const valorCacheFormatado = valorCache.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });

  const backlineNumerico = d.backline === "valor" ? (parseFloat(d.backlineValor) || 0) / 100 : 0;
  const backlineFormatado = backlineNumerico > 0
    ? backlineNumerico.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 })
    : null;

  const transporteNumerico = d.transporte === "valor" ? (parseFloat(d.transporteValor) || 0) / 100 : 0;
  const transporteFormatado = transporteNumerico > 0
    ? transporteNumerico.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 })
    : null;

  const valorTotal = valorCache + backlineNumerico + transporteNumerico;
  const valorTotalFormatado = valorTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
  const valorTotalExtenso = valorPorExtenso(valorTotal);

  const nomeSlug = (d.contratanteNome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  const dataEventoBr = formatData(d.data);
  const hashContrato = crypto.createHash("sha256")
    .update(nomeSlug + dataEventoBr + valorTotalFormatado + Date.now().toString())
    .digest("hex").substring(0, 16).toUpperCase();
  const dataAssinaturaBr = d.dataAssinatura ? formatData(d.dataAssinatura) : dataEventoBr;
  const dataAssinatura = new Date().toLocaleString("pt-BR", { timeZone: "America/Campo_Grande" });

  const enderecoArtista = addr.rua
    ? `${addr.rua} Nº ${addr.numero || ""}, Bairro ${addr.bairro || ""}, ${addr.cidade || ""}/${addr.estado || ""}`
    : "—";
  const foro = addr.cidade ? `${addr.cidade}-${addr.estado}` : "Campo Grande-MS";
  const cidadeEstadoContratante = d.cidade && d.uf ? `${d.cidade}/${d.uf}` : "";
  const cidadeEstadoEvento = d.cidadeEvento || foro;
  const rgTexto = d.contratanteRg
    ? `${d.contratanteRg}${d.contratanteOrgao ? " " + d.contratanteOrgao : ""}`
    : "não informado";
  const horasNum = d.horas || 2;
  const horasFormatado = (horasNum % 1 !== 0) ? `${Math.floor(horasNum)}:30` : `${horasNum}:00`;

  const baseFontSize = Math.round(9.5 * fs);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Contrato - ${escapeHtml(artist.name)}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:ital,wght@1,600;1,700&display=swap" rel="stylesheet">
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }

        @media screen {
            body {
                background-color: #9c8e82;
                display: flex; justify-content: center; align-items: flex-start;
                padding: 40px 20px; min-height: 100vh;
            }
            .sheet {
                width: 210mm; min-height: 297mm;
                box-shadow: 0 15px 40px rgba(0, 0, 0, 0.4);
            }
        }

        @media print {
            @page { size: A4; margin: 0; }
            body { background-color: transparent; padding: 0; }
            .sheet { width: 100%; min-height: 100vh; overflow: visible; box-shadow: none; margin: 0; }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }

        .sheet {
            background-color: #f5f5f5;
            color: #2b2b2b;
            font-family: 'Inter', sans-serif;
            font-size: ${baseFontSize}px;
            line-height: 1.4;
            position: relative;
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }

        .content-wrapper {
            padding: 40px 50px 60px 50px;
            flex-grow: 1;
            display: flex;
            flex-direction: column;
        }

        .header-block {
            position: absolute; top: 0; left: 0;
            background-color: #2d2d2d; color: #ffffff;
            width: 320px; padding: 30px 40px 20px 50px;
            border-bottom-right-radius: 60px; z-index: 2;
        }
        .header-block h1 { font-size: ${Math.round(22 * fs)}px; font-weight: 300; margin-bottom: 2px; letter-spacing: 1px; }
        .header-block h1 span { font-family: 'Playfair Display', serif; font-style: italic; font-weight: 700; }
        .header-block p { font-size: ${Math.round(9 * fs)}px; font-weight: 600; letter-spacing: 2px; color: #a3a3a3; text-transform: uppercase; }
        .header-logo { height: ${logoH}px; max-width: 180px; object-fit: contain; display: block; margin-bottom: 10px; }

        .contract-body { margin-top: ${140 + logoH}px; flex-grow: 1; }

        .parties-info {
            background: #e5e5e5;
            padding: 15px;
            border-radius: 8px;
            margin-bottom: 20px;
            text-align: justify;
        }
        .parties-info p { margin-bottom: 8px; }
        .parties-info p:last-child { margin-bottom: 0; }

        .clauses-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 15px 25px;
        }

        .clause-full { grid-column: 1 / -1; }

        .clause { margin-bottom: 8px; text-align: justify; }
        .clause h4 {
            font-size: ${Math.round(10 * fs)}px; font-weight: 700; color: #111;
            margin-bottom: 4px; display: flex; align-items: center; gap: 6px;
        }
        .clause h4 span {
            background: #2d2d2d; color: #fff; padding: 2px 5px;
            border-radius: 3px; font-size: ${Math.round(8 * fs)}px; font-weight: 600;
        }

        .clause-obs { color: #d97706; font-weight: 500; font-style: italic; margin-top: 4px; }

        .info-box {
            border: 1px solid #d4d4d8; border-radius: 6px; padding: 10px;
            background: #fafafa; margin-top: 5px;
        }
        .info-box.flex-between { display: flex; justify-content: space-between; align-items: center; }
        .info-box p { margin-bottom: 3px; }
        .info-box p:last-child { margin-bottom: 0; }
        .price-total { font-weight: 700; font-size: ${Math.round(11 * fs)}px; border-top: 1px solid #d4d4d8; padding-top: 4px; margin-top: 4px; display: flex; justify-content: space-between; }

        .signatures-wrapper {
            display: flex; justify-content: space-between; margin-top: 30px;
            padding: 0 20px;
        }
        .sig-box { width: 45%; text-align: center; }
        .sig-line { width: 100%; height: 1px; background-color: #2b2b2b; margin-bottom: 8px; }
        .sig-box p { font-weight: 600; font-size: ${Math.round(10 * fs)}px; color: #111; }
        .sig-box span { font-size: ${Math.round(8 * fs)}px; color: #71717a; }

        .ass-dig-bloco { margin: 0 auto 5px; padding: 6px 8px; border: 1px solid #2d2d2d44; border-radius: 4px; background: #fafafa; text-align: center; max-width: 180px; }
        .ass-dig-titulo { font-family: 'Inter', sans-serif; font-weight: 700; font-size: ${Math.round(7 * fs)}px; color: #2d2d2d; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 4px; border-bottom: 1px solid #2d2d2d22; padding-bottom: 3px; }
        .ass-dig-info { font-size: ${Math.round(8 * fs)}px; color: #555; line-height: 1.55; }
        .ass-dig-codigo { font-family: 'Courier New', monospace; font-size: ${Math.round(6.5 * fs)}px; color: #bbb; margin-top: 4px; letter-spacing: 1px; }

        .footer-block {
            position: absolute; bottom: 0; right: 0;
            background-color: #2d2d2d; color: #ffffff;
            padding: 12px 50px 12px 30px; border-top-left-radius: 20px;
            display: flex; gap: 20px; font-size: ${Math.round(9 * fs)}px; font-weight: 500; z-index: 2;
        }
        .footer-block span { display: flex; align-items: center; gap: 5px; color: #d1d5db; }
    </style>
</head>
<body>

    <div class="sheet">
        <div class="content-wrapper">

            <div class="header-block">
                ${logoBase64 ? `<img class="header-logo" src="data:${logoMime};base64,${logoBase64}" />` : ""}
                <h1>Contrato <span>${escapeHtml(artist.name)}</span></h1>
                <p>Prestação de Serviços Artísticos</p>
            </div>

            <div class="contract-body">

                <div class="parties-info">
                    <p>Pelo presente instrumento, de um lado denominado <strong>CONTRATANTE</strong>, <strong>${escapeHtml(d.contratanteNome || "")}</strong>, CPF/CNPJ: <strong>${escapeHtml(d.contratanteCpfCnpj || "")}</strong>, RG: <strong>${escapeHtml(rgTexto)}</strong>, residente na Rua: <strong>${escapeHtml(d.logradouro || "")}</strong>, Nº <strong>${escapeHtml(d.numero || "")}</strong>, <strong>${escapeHtml(d.bairro || "")}</strong>, CEP: <strong>${escapeHtml(d.cep || "")}</strong>, <strong>${escapeHtml(cidadeEstadoContratante)}</strong>${d.contratanteTelefone ? `, Tel: <strong>${escapeHtml(d.contratanteTelefone)}</strong>` : ""}.</p>
                    <p>De outro lado, <strong>"${escapeHtml(artist.name)}"</strong>, denominado <strong>CONTRATADO</strong>, ${artist.cnpj ? `empresa brasileira, CNPJ: <strong>${escapeHtml(artist.cnpj)}</strong>, ` : ""}com escritório na ${escapeHtml(enderecoArtista)}, têm entre si o seguinte:</p>
                </div>

                <div class="clauses-grid" style="display: block; column-count: 2; column-gap: 22px;">
                    ${clausulasDoContrato(artist, d).map((c, i) => `
                    <div class="clause" style="break-inside: avoid; margin-bottom: 8px;">
                        <h4><span>${String(i + 1).padStart(2, "0")}</span> ${c.titulo.toUpperCase()}</h4>
                        <p>${c.html}</p>
                        ${c.id === "pagamento" ? `<div class="info-box flex-between">
                            <div>
                                <p style="color: #71717a; font-size: ${Math.round(8 * fs)}px; margin-bottom: 2px;">DADOS BANCÁRIOS</p>
                                <p><strong>Titular:</strong> ${escapeHtml(bank.titular || artist.legalName || artist.name || "")}</p>
                                <p><strong>PIX:</strong> ${escapeHtml(bank.pix || artist.pixKey || artist.cnpj || "")}</p>
                            </div>
                            <div style="text-align: right;">
                                <p><strong>Banco:</strong> ${escapeHtml(bank.banco || "")}</p>
                                <p><strong>Conta:</strong> ${escapeHtml(bank.conta || "")}</p>
                                <p><strong>Agência:</strong> ${escapeHtml(bank.agencia || "")}</p>
                            </div>
                        </div>` : ""}
                    </div>`).join("")}
                </div>

                <!-- Assinaturas -->
                <div class="signatures-wrapper">
                    <div class="sig-box" data-contratante-signature>
                        ${contratanteSignatureHtml(d.nomeAssinaturaContratante) || (d.assinarDigitalmente !== false ? `<div style="height: 70px;"></div>` : "")}
                        <div class="sig-line"></div>
                        <p>${escapeHtml((d.contratanteNome || "Contratante").toUpperCase())}</p>
                        <span>CONTRATANTE</span>
                    </div>
                    <div class="sig-box">
                        ${d.assinarDigitalmente !== false ? `
                        <div class="ass-dig-bloco">
                            <div class="ass-dig-titulo">Certificado</div>
                            <div class="ass-dig-info"><strong>${escapeHtml(artist.legalName || artist.name)}</strong></div>
                            <div class="ass-dig-info">CNPJ: ${escapeHtml(artist.cnpj || "")}</div>
                            <div class="ass-dig-info">${escapeHtml(dataAssinatura)}</div>
                            <div class="ass-dig-codigo">${hashContrato}</div>
                        </div>` : ""}
                        <div class="sig-line"></div>
                        <p>${escapeHtml(artist.name.toUpperCase())}${artist.legalName && artist.legalName !== artist.name ? ` (${escapeHtml(artist.legalName)})` : ""}</p>
                        <span>CONTRATADO</span>
                    </div>
                </div>

            </div>

            <div class="footer-block">
                <span>${escapeHtml(addr.cidade || "Campo Grande")}/${escapeHtml(addr.estado || "MS")}, ${new Date().getFullYear()}</span>
            </div>

        </div>
    </div>

</body>
</html>`;
}
