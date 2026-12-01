import { isBusinessDay } from "./dates";
/**
 * Ciclo do cartão de crédito (regras puras).
 *
 * - Cada fatura é identificada pelo mês em que FECHA ("AAAA-MM").
 * - Compra feita ANTES do dia de fechamento entra na fatura daquele mês; no dia do fechamento ou depois, vai para a próxima.
 * - Vencimento: se o dia de vencimento é maior que o de fechamento, vence no mesmo mês; senão, no mês seguinte.
 * - Dias que não existem no mês (ex.: 31 em fevereiro) viram o último dia do mês.
 */

export function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

export function somarMeses(mesRef: string, n: number): string {
  const [y, m] = mesRef.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function dataNoMes(mesRef: string, dia: number): string {
  const [y, m] = mesRef.split("-").map(Number) as [number, number];
  return `${mesRef}-${String(Math.min(dia, diasNoMes(y, m))).padStart(2, "0")}`;
}

export function dataFechamento(fatura: string, diaFechamento: number): string {
  return dataNoMes(fatura, diaFechamento);
}

export function dataVencimento(fatura: string, diaFechamento: number, diaVencimento: number): string {
  return dataNoMes(diaVencimento > diaFechamento ? fatura : somarMeses(fatura, 1), diaVencimento);
}

/** Fatura em que uma compra feita na data entra. */
export function faturaDaCompra(data: string, diaFechamento: number): string {
  const mes = data.slice(0, 7);
  return data < dataFechamento(mes, diaFechamento) ? mes : somarMeses(mes, 1);
}

/** Período de compras da fatura: do fechamento anterior (inclusive) ao fechamento dela (exclusive). */
export function periodoDaFatura(fatura: string, diaFechamento: number): { inicio: string; fim: string } {
  return { inicio: dataFechamento(somarMeses(fatura, -1), diaFechamento), fim: dataFechamento(fatura, diaFechamento) };
}

/** Divide o total em parcelas iguais; os centavos que sobram vão para a 1ª parcela, como fazem os bancos. */
export function dividirParcelas(totalCents: number, n: number): number[] {
  if (!Number.isInteger(n) || n < 1) throw new Error("Número de parcelas inválido");
  const base = Math.floor(totalCents / n);
  const parcelas = Array.from({ length: n }, () => base);
  parcelas[0]! += totalCents - base * n;
  return parcelas;
}

export interface Plano {
  totalCents: number;
  parcelas: number;
  /** Fatura da 1ª parcela. */
  primeiraFatura: string;
  /** Parcelas pagas antes de o app existir (não entram em dívida nem em compromisso). */
  pagasAntes: number;
  /** Antecipação: fatura em que as parcelas restantes foram quitadas de uma vez. */
  quitadaEm?: string | null;
  /** Desconto obtido na antecipação. */
  descontoCents?: number;
}

/** Parcelas que ainda contam no app, com a fatura de cada uma. */
export function cronograma(p: Plano): { numero: number; fatura: string; valorCents: number; antecipadas?: number }[] {
  const todas = dividirParcelas(p.totalCents, p.parcelas)
    .map((valorCents, i) => ({ numero: i + 1, fatura: somarMeses(p.primeiraFatura, i), valorCents }))
    .filter((x) => x.numero > p.pagasAntes);
  if (!p.quitadaEm) return todas;
  // Antecipação: as parcelas depois da fatura escolhida entram nela de uma vez (com desconto)
  const ate = todas.filter((x) => x.fatura < p.quitadaEm!);
  const resto = todas.filter((x) => x.fatura >= p.quitadaEm!);
  if (resto.length === 0) return ate;
  const soma = resto.reduce((s, x) => s + x.valorCents, 0) - (p.descontoCents ?? 0);
  return [...ate, { numero: resto[0]!.numero, fatura: p.quitadaEm, valorCents: Math.max(0, soma), antecipadas: resto.length }];
}

/** Valor que ainda será cobrado (o que vira dívida do cartão quando o plano é registrado). */
export function restanteCents(p: Plano): number {
  return cronograma(p).reduce((s, x) => s + x.valorCents, 0);
}

export type SituacaoFatura = "aberta" | "fechada" | "parcial" | "paga" | "vencida" | "futura";

export function situacaoFatura(o: { hoje: string; fechamento: string; vencimento: string; totalCents: number; pagoCents: number; fechamentoAnterior: string }): SituacaoFatura {
  if (o.hoje < o.fechamentoAnterior) return "futura";
  if (o.hoje < o.fechamento) return "aberta";
  if (o.totalCents <= 0 || o.pagoCents >= o.totalCents) return "paga";
  // Vencimento em fim de semana ou feriado pode ser pago no próximo dia útil
  if (o.hoje > vencimentoUtil(o.vencimento)) return "vencida";
  return o.pagoCents > 0 ? "parcial" : "fechada";
}

/** Data em que a fatura pode ser paga sem atraso: o vencimento, ou o próximo dia útil. */
export function vencimentoUtil(vencimento: string): string {
  let d = vencimento;
  while (!isBusinessDay(d)) d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  return d;
}

/** Mês (AAAA-MM) em que a fatura vence — é assim que o banco chama a fatura ("fatura de dezembro"). */
export function mesDeVencimento(fatura: string, diaFechamento: number, diaVencimento: number): string {
  return dataVencimento(fatura, diaFechamento, diaVencimento).slice(0, 7);
}

/** Fatura (mês de fechamento) que vence no mês `mesVenc`. */
export function faturaQueVenceEm(mesVenc: string, diaFechamento: number, diaVencimento: number): string {
  return diaVencimento > diaFechamento ? mesVenc : somarMeses(mesVenc, -1);
}

/** Quantas parcelas caem em faturas que já venceram (sugestão de "pagas antes do app"). A fatura fechada que ainda vai vencer não conta. */
export function parcelasJaVencidas(parcelas: number, primeiraFatura: string, diaFechamento: number, diaVencimento: number, hoje: string): number {
  const vencidas = cronograma({ totalCents: 1, parcelas, primeiraFatura, pagasAntes: 0 }).filter((p) => vencimentoUtil(dataVencimento(p.fatura, diaFechamento, diaVencimento)) < hoje).length;
  return Math.min(parcelas - 1, vencidas);
}
