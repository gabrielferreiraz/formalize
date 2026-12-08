export type CategoriaContrato = "banda" | "solo" | "cantor" | "dupla" | "dj" | "outros";

const ALIASES: Record<string, CategoriaContrato> = {
  banda: "banda", "banda-grupo": "banda", "cantor-banda": "banda", coral: "banda",
  solo: "solo", "musico-solo": "solo",
  cantor: "cantor", "cantor-solo": "cantor",
  dupla: "dupla",
  dj: "dj", "dj-produtor": "dj",
};

/** Converte o valor gravado no cadastro (há várias grafias) para o tipo de contrato. */
export function normalizarCategoria(
  categoria: string | null | undefined,
  instrumentos?: string | null,
): CategoriaContrato {
  const c = (categoria || "").trim().toLowerCase();
  // Cadastros antigos sem categoria, mas com instrumentos, sempre foram tratados como banda
  if (!c) return instrumentos ? "banda" : "outros";
  return ALIASES[c] ?? "outros";
}
