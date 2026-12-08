import { escapeHtml } from "@/lib/templates/utils";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

/**
 * Validates that an external asset URL (logo, background, base PDF) points
 * exclusively to the configured Cloudflare R2 origin over HTTPS.
 * Blocks SSRF against internal hosts, localhost, metadata IPs, and non-HTTPS schemes.
 */
export function isAllowedAssetUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const hostname = parsed.hostname.toLowerCase();

  const configuredPublicUrl = process.env.R2_PUBLIC_URL;
  if (configuredPublicUrl) {
    try {
      const allowedHost = new URL(configuredPublicUrl).hostname.toLowerCase();
      if (hostname === allowedHost) return true;
    } catch {
      // fall through to endpoint check
    }
  }

  const configuredEndpoint = process.env.R2_ENDPOINT;
  if (configuredEndpoint) {
    try {
      const endpointHost = new URL(configuredEndpoint).hostname.toLowerCase();
      if (hostname === endpointHost) return true;
    } catch {
      // ignore
    }
  }

  // Fallback only if env vars are not configured (e.g. local dev without R2_PUBLIC_URL)
  if (!configuredPublicUrl && !configuredEndpoint) {
    return (
      hostname.endsWith(".r2.dev") ||
      hostname.endsWith(".r2.cloudflarestorage.com")
    );
  }

  return false;
}

/**
 * Validates and normalizes a CSS hex color (#RGB or #RRGGBB).
 */
export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (HEX_COLOR_RE.test(trimmed)) return trimmed;
  }
  return fallback;
}

/**
 * Restricts an upstream Content-Type header to a safe image MIME type
 * so it can never break out of a `data:${mime};base64,...` HTML attribute.
 */
export function sanitizeImageMime(mime: string | null | undefined): string {
  if (!mime) return "image/png";
  const base = mime.split(";")[0].trim().toLowerCase();
  return ALLOWED_IMAGE_MIMES.has(base) ? base : "image/png";
}

/**
 * Strict allowlist sanitizer for contract clause HTML.
 * Escapes all HTML first, then restores only safe, attribute-free inline
 * formatting tags (`<strong>`, `<b>`, `<em>`, `<i>`, `<u>`, `<br>`, `<p>`).
 */
export function sanitizeClauseHtml(html: string): string {
  const escaped = escapeHtml(html || "");
  return escaped.replace(
    /&lt;(\/?)(strong|b|em|i|u|p|br)\s*\/?&gt;/gi,
    (_match, slash: string, tag: string) => {
      const lower = tag.toLowerCase();
      if (lower === "br") return "<br>";
      return `<${slash ? "/" : ""}${lower}>`;
    },
  );
}

/**
 * Removes internal reserved keys that must never be supplied by untrusted clients.
 */
export function stripReservedDocumentKeys<T extends Record<string, unknown>>(
  data: T,
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === "_clausulas" || k === "_clausulasTitulo") continue;
    cleaned[k] = v;
  }
  return cleaned;
}

/**
 * Restrictive CSP for server-rendered HTML preview endpoints on the app origin.
 * `sandbox` isolates the document into an opaque origin and disables scripts.
 */
export const PREVIEW_HTML_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:;";
