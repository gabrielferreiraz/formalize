import { prisma } from "@/lib/prisma";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Busca usuário sem diferenciar maiúsculas (há cadastros antigos com maiúscula).
 * O filtro em JS existe porque o ILIKE do Postgres trata "_" e "%" como curinga.
 */
export async function findUserByEmail(email: string) {
  const exact = await prisma.user.findUnique({ where: { email: email.trim() } });
  if (exact) return exact;

  const target = normalizeEmail(email);
  const candidates = await prisma.user.findMany({
    where: { email: { equals: target, mode: "insensitive" } },
  });
  const matches = candidates.filter((u) => u.email.toLowerCase() === target);
  return matches.length === 1 ? matches[0] : null;
}
