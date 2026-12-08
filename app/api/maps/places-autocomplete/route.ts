import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

// Bounded in-memory rate limit: 60 requests per user per 15 min
const userMap = new Map<string, { count: number; resetAt: number }>();
const MAX_KEYS = 1000;

function rateLimit(key: string): boolean {
  const now = Date.now();
  if (userMap.size > MAX_KEYS) {
    userMap.forEach((v, k) => {
      if (v.resetAt < now) userMap.delete(k);
    });
    while (userMap.size > MAX_KEYS) {
      const oldest = userMap.keys().next().value;
      if (!oldest) break;
      userMap.delete(oldest);
    }
  }
  const entry = userMap.get(key);
  if (!entry || entry.resetAt < now) {
    userMap.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 60) return false;
  entry.count++;
  return true;
}

const GOOGLE_PLACES_URL = "https://maps.googleapis.com/maps/api/place/autocomplete/json";
// Campo Grande - MS (viés geográfico para priorizar resultados locais)
const CG_MS_COORDS = "-20.4697,-54.6201";
const CG_MS_RADIUS_METERS = "150000";

function isAddressLikeQuery(query: string): boolean {
  const q = query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

  return /^(rua|r\.|avenida|av\.|travessa|tv\.|alameda|rodovia|estrada|praca|praça)\b/.test(q);
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id || session.user.active === false) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!rateLimit(session.user.id)) {
    return NextResponse.json({ error: "Muitas requisições. Aguarde alguns minutos." }, { status: 429 });
  }

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!query || query.length < 2 || query.length > 200) {
    return NextResponse.json({ predictions: [] });
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Serviço de busca indisponível." }, { status: 500 });
  }

  const url = new URL(GOOGLE_PLACES_URL);
  url.searchParams.set("input", query);
  url.searchParams.set("language", "pt-BR");
  url.searchParams.set("region", "br");
  url.searchParams.set("components", "country:br");
  url.searchParams.set("location", CG_MS_COORDS);
  url.searchParams.set("radius", CG_MS_RADIUS_METERS);
  if (isAddressLikeQuery(query)) {
    url.searchParams.set("types", "address");
  }
  url.searchParams.set("key", apiKey);

  try {
    const response = await fetch(url.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const data = await response.json();

    if (!response.ok) {
      return NextResponse.json({ error: "Falha ao consultar endereços." }, { status: 502 });
    }

    const predictions = Array.isArray(data?.predictions)
      ? data.predictions
          .map((p: any) => p?.description)
          .filter((d: unknown): d is string => typeof d === "string" && d.trim().length > 0)
      : [];

    return NextResponse.json({ predictions });
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao consultar endereços." },
      { status: 500 }
    );
  }
}
