import { montarClausulas } from "@/lib/templates/contrato/clauses";

export interface ClausulaContrato {
  id: string;
  ordem: number;
  titulo: string;
  corpo: string; // HTML with {{var}} placeholders
  tipo: "clausula" | "obs";
  opcional: boolean;
  ativa: boolean;
}

export type ContratoTipo = "banda" | "solo" | "dj" | "generico" | "custom";

export type ClausulaVars = Record<string, string>;

export function interpolarClausula(texto: string, vars: ClausulaVars): string {
  return texto.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

export const PRESET_LABELS: Record<string, string> = {
  banda: "Banda",
  solo: "Solo",
  dj: "DJ",
  generico: "Genérico",
};

export function getPresetClausulas(tipo: ContratoTipo): ClausulaContrato[] {
  const categoria = tipo === "banda" || tipo === "solo" || tipo === "dj" ? tipo : "outros";
  const v = (nome: string) => `{{${nome}}}`;
  return montarClausulas(categoria, {
    data: v("dataEventoBr"), horario: v("horario"), duracao: v("horasFormatado"), evento: v("evento"),
    local: v("local"), cidade: v("cidadeEvento"), total: v("valorTotalFormatado"), extenso: v("valorTotalExtenso"),
    pagamento: v("formaPagamento"), instrumentos: v("artistaInstrumentos"), pessoas: v("pessoasBanda"),
    foro: v("foro"), deslocamento: v("transporteTexto"),
  }).map((cl, i) => ({
    id: cl.id, ordem: i + 1, titulo: cl.titulo, corpo: cl.html,
    tipo: "clausula" as const, opcional: false, ativa: true,
  }));
}
