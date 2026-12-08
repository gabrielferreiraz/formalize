/**
 * Texto único das cláusulas, usado por todos os modelos de contrato (ctr-001..006)
 * e pelos presets do editor. Os modelos cuidam só do visual.
 */
import { escapeHtml, formatData, valorPorExtenso } from "@/lib/templates/utils";
import { normalizarCategoria, type CategoriaContrato } from "./categoria";

export interface Clausula {
  id: string;
  titulo: string;
  html: string;
}

interface Perfil {
  servico: string;
  pessoas: number;
  formato: (instrumentos: string) => string;
  estrutura: string;
  repertorio: string;
}

const com = (instrumentos: string) => (instrumentos ? ` (${instrumentos})` : "");

const REPERTORIO =
  "O repertório é definido pelo CONTRATADO. Pedidos do CONTRATANTE devem ser enviados com pelo menos 15 dias de antecedência e serão atendidos quando possível.";

export const PERFIS: Record<CategoriaContrato, Perfil> = {
  banda: {
    servico: "show musical",
    pessoas: 7,
    formato: (i) => `Apresentação em formato de banda${com(i)}.`,
    estrutura: "O CONTRATANTE fornecerá o sistema de som (PA) adequado ao público e ao local. O CONTRATADO levará os instrumentos e equipamentos de uso próprio.",
    repertorio: REPERTORIO,
  },
  solo: {
    servico: "apresentação musical",
    pessoas: 3,
    formato: (i) => `Apresentação musical solo${com(i)}.`,
    estrutura: "O CONTRATANTE fornecerá o sistema de som (PA) adequado ao local. O CONTRATADO levará os instrumentos e equipamentos de uso próprio.",
    repertorio: REPERTORIO,
  },
  cantor: {
    servico: "apresentação musical",
    pessoas: 3,
    formato: (i) => `Apresentação vocal${com(i)}, com acompanhamento ao vivo ou base gravada, a critério do CONTRATADO.`,
    estrutura: "O CONTRATANTE fornecerá o sistema de som (PA) e microfone adequados ao local.",
    repertorio: REPERTORIO,
  },
  dupla: {
    servico: "show musical",
    pessoas: 4,
    formato: (i) => `Apresentação em formato de dupla${com(i)}.`,
    estrutura: "O CONTRATANTE fornecerá o sistema de som (PA) adequado ao público e ao local. O CONTRATADO levará os instrumentos e equipamentos de uso próprio.",
    repertorio: REPERTORIO,
  },
  dj: {
    servico: "apresentação como DJ",
    pessoas: 3,
    formato: () => "Apresentação de DJ set, incluindo a seleção e a mixagem das músicas.",
    estrutura: "O CONTRATANTE fornecerá o sistema de som (PA) adequado ao local e uma mesa ou cabine firme e protegida. O CONTRATADO levará os equipamentos pessoais de DJ.",
    repertorio: "A seleção musical é definida pelo CONTRATADO. Estilos e músicas de preferência do CONTRATANTE devem ser informados com pelo menos 7 dias de antecedência.",
  },
  outros: {
    servico: "apresentação artística",
    pessoas: 3,
    formato: (i) => `Apresentação artística no formato combinado entre as partes${com(i)}.`,
    estrutura: "O CONTRATANTE fornecerá a estrutura técnica adequada ao local. O CONTRATADO levará os equipamentos de uso próprio.",
    repertorio: "O conteúdo artístico é definido pelo CONTRATADO. Pedidos do CONTRATANTE devem ser enviados com pelo menos 15 dias de antecedência e serão atendidos quando possível.",
  },
};

/** Todos os valores já devem chegar escapados. */
export interface ClausulaValores {
  data: string;
  horario: string;
  duracao: string;
  evento: string;
  local: string;
  cidade: string;
  total: string;
  extenso: string;
  pagamento: string;
  instrumentos: string;
  pessoas: string;
  foro: string;
  deslocamento: string;
}

export function montarClausulas(categoria: CategoriaContrato, v: ClausulaValores): Clausula[] {
  const p = PERFIS[categoria];
  const c = (id: string, titulo: string, html: string): Clausula => ({ id, titulo, html });
  const evento = v.evento ? ` no evento <strong>${v.evento}</strong>,` : "";
  const horario = v.horario ? `, com início às <strong>${v.horario}</strong>` : "";
  const local = [v.local, v.cidade].filter(Boolean).join(", ");

  return [
    c("objeto", "Objeto, Data e Local",
      `O CONTRATADO realizará ${p.servico}${evento} em <strong>${v.data}</strong>${horario}, com duração de <strong>${v.duracao}</strong>, no local <strong>${local}</strong>.`),
    c("formato", "Formato da Apresentação", p.formato(v.instrumentos)),
    c("valor", "Valor",
      `O valor total é de <strong>${v.total}</strong> (${v.extenso}).`),
    c("pagamento", "Pagamento",
      `Forma de pagamento: <strong>${v.pagamento}</strong>.`),
    c("estrutura", "Estrutura Técnica",
      `${p.estrutura} O local deve oferecer espaço seguro, energia elétrica adequada e, em área aberta, proteção contra chuva.`),
    c("logistica", "Deslocamento e Alimentação",
      `${v.deslocamento} O CONTRATANTE fornecerá água e alimentação para <strong>${v.pessoas}</strong> pessoas.`),
    c("repertorio", "Repertório", p.repertorio),
    c("horarios", "Atrasos e Horas Extras",
      "Atrasos causados pelo CONTRATANTE ou pelo local não reduzem o valor nem obrigam a estender o horário de término. Tempo extra depende de acordo prévio sobre o valor adicional."),
    c("rescisao", "Cancelamento",
      "A parte que desistir, com aviso por escrito, pagará à outra multa sobre o valor total de: <strong>10%</strong> se avisar com 15 dias ou mais de antecedência; <strong>50%</strong> se avisar com menos de 15 dias, inclusive no dia. Se a desistência for do CONTRATADO, ele também devolverá o que recebeu. Em caso fortuito ou força maior comprovados, não há multa: as partes remarcam a data ou os valores pagos são devolvidos."),
    c("interrupcao", "Interrupção da Apresentação",
      "O CONTRATADO poderá interromper a apresentação diante de risco à integridade de pessoas ou equipamentos, agressão do público ou falha de estrutura que não tenha causado. Nesses casos, o valor contratado continua devido."),
    c("licencas", "Licenças e Segurança",
      "Cabem ao CONTRATANTE os alvarás, a segurança do local, o recolhimento de direitos autorais ao ECAD e as demais exigências legais do evento."),
    c("foro", "Foro",
      `Fica eleito o foro da comarca de <strong>${v.foro}</strong> para resolver questões deste contrato.`),
  ];
}

const moeda = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const centavos = (modo: unknown, valor: unknown) =>
  modo === "valor" ? (parseFloat(String(valor)) || 0) / 100 : 0;

export function clausulasDoContrato(
  artist: Record<string, any>,
  d: Record<string, any>,
): Clausula[] {
  const categoria = normalizarCategoria(artist.categoria, artist.instruments);
  const addr = artist.address || {};
  const foro = addr.cidade ? [addr.cidade, addr.estado].filter(Boolean).join("-") : "Campo Grande-MS";

  const cache = (parseFloat(d.cache) || 0) / 100;
  const backline = centavos(d.backline, d.backlineValor);
  const transporte = centavos(d.transporte, d.transporteValor);
  const total = cache + backline + transporte;

  const horas = Number(d.horas) || 2;
  const duracao = horas % 1 !== 0 ? `${Math.floor(horas)}h30` : `${horas}h`;

  // O formulário sempre envia pessoasBanda (padrão 7): só vale para banda
  const pessoas = (categoria === "banda" && Number(d.pessoasBanda)) || PERFIS[categoria].pessoas;

  const deslocamento = transporte > 0
    ? `O deslocamento é cobrado à parte, no valor de <strong>${moeda(transporte)}</strong>, já somado ao total.`
    : "O deslocamento do artista e equipe está incluído no valor.";

  const lista = montarClausulas(categoria, {
    data: escapeHtml(formatData(d.data)),
    horario: escapeHtml(d.horario || ""),
    duracao,
    evento: escapeHtml(d.evento || ""),
    local: escapeHtml(d.local || ""),
    cidade: escapeHtml(d.cidadeEvento || foro),
    total: moeda(total),
    extenso: escapeHtml(valorPorExtenso(total)),
    pagamento: escapeHtml(String(d.formaPagamento || "").trim() || "50% na assinatura e 50% uma semana antes do evento"),
    instrumentos: escapeHtml(artist.instruments || ""),
    pessoas: String(pessoas),
    foro: escapeHtml(foro),
    deslocamento,
  });

  const extra = (id: string, titulo: string, texto: unknown) => {
    if (typeof texto !== "string" || !texto.trim()) return;
    lista.push({ id, titulo, html: escapeHtml(texto.trim()).replace(/\n/g, "<br>") });
  };
  extra("rider", "Rider Técnico", d.riderTecnico);
  extra("especial", "Cláusulas Especiais", d.clausulasEspeciais);
  extra("obs", "Observações", d.observacoes);

  return lista;
}
