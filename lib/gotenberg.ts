const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_BYTES = 30 * 1024 * 1024; // 30 MB

/**
 * Envia HTML para o Gotenberg e retorna o PDF como Buffer.
 */
export async function sendToGotenberg(html: string): Promise<Buffer> {
  // Padrão mantido até a variável estar garantida no servidor
  const gotenbergUrl =
    process.env.GOTENBERG_URL || "https://reobote-gotenberg-api-pdf.to0i0r.easypanel.host";

  const htmlByteLen = Buffer.byteLength(html, "utf8");
  if (htmlByteLen > MAX_HTML_BYTES) {
    throw new Error("HTML excede o tamanho máximo permitido para geração de PDF.");
  }

  const form = new FormData();
  form.append("files", new Blob([html], { type: "text/html" }), "index.html");
  form.append("paperWidth", "21.0");
  form.append("paperHeight", "29.7");
  form.append("marginTop", "0.0");
  form.append("marginBottom", "0.0");
  form.append("marginLeft", "0.0");
  form.append("marginRight", "0.0");
  form.append("scale", "1.0");
  form.append("printBackground", "true");
  form.append("preferCssPageSize", "true");

  const headers: Record<string, string> = {};
  if (process.env.GOTENBERG_API_KEY) {
    headers["Authorization"] = `Bearer ${process.env.GOTENBERG_API_KEY}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  let res: Response;
  try {
    res = await fetch(
      `${gotenbergUrl.replace(/\/+$/, "")}/forms/chromium/convert/html`,
      { method: "POST", body: form, headers, signal: controller.signal },
    );
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new Error("Geração de PDF expirou (45s). Tente novamente.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gotenberg error ${res.status}: ${text.slice(0, 300)}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_PDF_BYTES) {
    throw new Error("PDF gerado excede o limite máximo permitido.");
  }
  return buf;
}
