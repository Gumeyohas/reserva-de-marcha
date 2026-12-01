/** Regras puras do planejamento (sem banco). Tudo em centavos; meses em AAAA-MM. */
import type { Certainty } from "@/db/schema";
import { diasNoMes, somarMeses } from "./card";
import { isBusinessDay } from "./dates";

export type Cenario = "conservador" | "provavel" | "otimista";

export const CENARIOS: Record<Cenario, { label: string; descricao: string }> = {
  conservador: { label: "Conservador", descricao: "Só entradas certas; todas as saídas, até as incertas" },
  provavel: { label: "Provável", descricao: "Entradas certas e prováveis; todas as saídas" },
  otimista: { label: "Otimista", descricao: "Todas as entradas; saídas incertas ficam de fora" },
};

/** O item entra na projeção deste cenário? */
export function entraNoCenario(kind: "receita" | "despesa", certeza: Certainty, cenario: Cenario): boolean {
  if (kind === "receita") {
    if (cenario === "conservador") return certeza === "certa";
    if (cenario === "provavel") return certeza !== "incerta";
    return true;
  }
  return cenario === "otimista" ? certeza !== "incerta" : true;
}

/** N-ésimo dia útil do mês (1 = primeiro). */
export function enesimoDiaUtil(mes: string, n: number): string {
  let d = `${mes}-01`;
  let conta = isBusinessDay(d) ? 1 : 0;
  while (conta < n) {
    d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
    if (d.slice(0, 7) !== mes) return d; // n maior que os dias úteis do mês: cai no começo do seguinte
    if (isBusinessDay(d)) conta++;
  }
  return d;
}

/** Data em que um compromisso acontece no mês (dia fixo, limitado ao fim do mês, ou N-ésimo dia útil). */
export function ocorrenciaNoMes(c: { dayOfMonth: number; businessDay: boolean }, mes: string): string {
  if (c.businessDay) return enesimoDiaUtil(mes, c.dayOfMonth);
  const [y, m] = mes.split("-").map(Number) as [number, number];
  return `${mes}-${String(Math.min(c.dayOfMonth, diasNoMes(y, m))).padStart(2, "0")}`;
}

/** O compromisso vale neste mês? */
export function compromissoAtivoNoMes(c: { startMonth: string; endMonth: string | null; active: boolean }, mes: string): boolean {
  return c.active && mes >= c.startMonth && (!c.endMonth || mes <= c.endMonth);
}

/**
 * Parcelas de uma compra. Sem juros: divide igual, centavos na 1ª (como os bancos).
 * Com juros (% ao mês): tabela Price, parcela fixa = PV × i / (1 − (1 + i)^−n).
 */
export function parcelasDaCompra(totalCents: number, n: number, jurosMensalPct = 0): number[] {
  if (n <= 1) return [totalCents];
  if (!jurosMensalPct) {
    const base = Math.floor(totalCents / n);
    const p = Array.from({ length: n }, () => base);
    p[0]! += totalCents - base * n;
    return p;
  }
  const i = jurosMensalPct / 100;
  const parcela = Math.round((totalCents * i) / (1 - (1 + i) ** -n));
  return Array.from({ length: n }, () => parcela);
}

/** Meses entre dois AAAA-MM, inclusive. */
export function mesesEntre(inicio: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => somarMeses(inicio, i));
}

/**
 * Sugestão de verba fixa de gastos livres por fatura: o maior valor que, cobrado em cada fatura do cartão
 * (nas datas de vencimento), não deixa o saldo em conta cair abaixo da reserva em nenhum dia da projeção.
 * `serie` é o saldo dia a dia projetado SEM a verba. Dias antes do primeiro vencimento não limitam (a verba
 * ainda não foi cobrada); folga acumulada em meses bons pode cobrir meses apertados.
 * Arredondada para baixo a R$ 50; nunca negativa.
 */
export function sugerirGastoLivre(serie: { data: string; saldoCents: number }[], reservaCents: number, vencimentos: string[]): number {
  const datas = [...vencimentos].sort();
  let teto = Infinity;
  for (const ponto of serie) {
    const cobrancas = datas.filter((d) => d <= ponto.data).length;
    if (cobrancas === 0) continue;
    teto = Math.min(teto, (ponto.saldoCents - reservaCents) / cobrancas);
  }
  if (!Number.isFinite(teto) || teto <= 0) return 0;
  return Math.floor(teto / 5000) * 5000;
}

/**
 * Gasto único no ciclo aberto do cartão (pago no primeiro vencimento): o maior valor que não deixa o saldo
 * abaixo do piso em nenhum dia a partir desse vencimento. Arredondado para baixo a R$ 50; nunca negativo.
 */
export function gastoUnicoNoCiclo(serie: { data: string; saldoCents: number }[], pisoCents: number, primeiroVencimento: string): number {
  const pontos = serie.filter((x) => x.data >= primeiroVencimento);
  if (pontos.length === 0) return 0;
  const folga = Math.min(...pontos.map((x) => x.saldoCents - pisoCents));
  return folga <= 0 ? 0 : Math.floor(folga / 5000) * 5000;
}
