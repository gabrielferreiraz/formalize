import { isAllowedAssetUrl, sanitizeImageMime } from "@/lib/security";

interface CacheEntry {
  buffer: Buffer;
  mime: string;
  cachedAt: number;
}

const cache = new Map<string, CacheEntry>();
const TTL = 1000 * 60 * 60; // 1 hora
const MAX_ENTRIES = 50;
const MAX_ASSET_BYTES = 10 * 1024 * 1024; // 10 MB per asset
const MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB total cache budget
const FETCH_TIMEOUT_MS = 10_000;

let totalCachedBytes = 0;

function evictExpiredAndOverflow() {
  const now = Date.now();
  cache.forEach((entry, key) => {
    if (now - entry.cachedAt >= TTL) {
      totalCachedBytes -= entry.buffer.length;
      cache.delete(key);
    }
  });
  while (cache.size > MAX_ENTRIES || totalCachedBytes > MAX_TOTAL_BYTES) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    if (oldest) totalCachedBytes -= oldest.buffer.length;
    cache.delete(oldestKey);
  }
}

export async function fetchWithCache(
  url: string,
): Promise<{ buffer: Buffer; mime: string }> {
  if (!isAllowedAssetUrl(url)) {
    throw new Error("Blocked disallowed asset URL");
  }

  const cached = cache.get(url);
  if (cached && Date.now() - cached.cachedAt < TTL) {
    // Refresh LRU order
    cache.delete(url);
    cache.set(url, cached);
    return { buffer: cached.buffer, mime: cached.mime };
  }

  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Fetch failed (${res.status})`);

  const contentLength = Number(res.headers.get("content-length") || "0");
  if (contentLength > MAX_ASSET_BYTES) {
    throw new Error("Asset exceeds maximum allowed size");
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_ASSET_BYTES) {
    throw new Error("Asset exceeds maximum allowed size");
  }

  const mime = sanitizeImageMime(res.headers.get("content-type"));

  if (cached) {
    totalCachedBytes -= cached.buffer.length;
    cache.delete(url);
  }
  cache.set(url, { buffer, mime, cachedAt: Date.now() });
  totalCachedBytes += buffer.length;
  evictExpiredAndOverflow();

  return { buffer, mime };
}
