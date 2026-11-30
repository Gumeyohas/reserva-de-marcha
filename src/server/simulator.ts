import type { DB } from "@/db/types";
import { dataVencimento, faturaDaCompra, somarMeses } from "@/lib/card";
import { todayISO } from "@/lib/dates";
import { parcelasDaCompra, type Cenario } from "@/lib/planning";
import { listAccounts } from "./accounts";
import { listCards } from "./cards";
import { DomainError } from "./errors";
import { projetar, type Extra } from "./projection";

export type Prioridade = "necessaria" | "planejada" | "desejo";

export interface Compra {
  descricao: string;
  valorCents: number;
  data: string;
  accountId: string;
  jurosMensalPct: number;
  prioridade: Prioridade;
}

export interface OpcaoSimulada {
  parcelas: number;
  parcelaCents: number;
  totalPagoCents: number;
  jurosCents: number;
  primeiraFatura: string | null;
  ultimaFatura: string | null;
  usoReservaExtraCents: number;
  piorMes: { mes: string; sobraCents: number } | null;
  menorSaldo: { data: string; valorCents: number };
  faltaCaixa: { data: string; valorCents: number } | null;
  limiteDepoisCents: number | null;
  cabeNoLimite: boolean;
  porMes: { mes: string; semCents: number; comCents: number }[];
}

/**
 * Simula uma compra em várias formas de pagamento sem gravar nada.
 * Compara cada opção com a projeção sem a compra (mesmo cenário).
 */
export async function simular(db: DB, userId: string, compra: Compra, opcoesParcelas: number[], o: { cenario?: Cenario; hoje?: string; meses?: number } = {}) {
  if (!compra.descricao.trim()) throw new DomainError("Descreva a compra");
  if (!(compra.valorCents > 0)) throw new DomainError("Informe o valor");
  if (compra.jurosMensalPct < 0 || compra.jurosMensalPct > 20) throw new DomainError("Juros ao mês: de 0 a 20%");
  const hoje = o.hoje ?? todayISO();
  const meses = o.meses ?? 12;
  const [cards, contas] = await Promise.all([listCards(db, userId), listAccounts(db, userId)]);
  const card = cards.find((c) => c.id === compra.accountId);
  if (!card && !contas.some((c) => c.id === compra.accountId)) throw new DomainError("Escolha o cartão ou a conta");
  const opcoes = [...new Set(card ? opcoesParcelas.filter((n) => n >= 1 && n <= 24) : [1])].sort((a, b) => a - b);

  const base = await projetar(db, userId, { hoje, meses, cenario: o.cenario });
  const sobraBase = new Map(base.meses.map((m) => [m.mes, m.sobraCents]));

  const resultados: OpcaoSimulada[] = [];
  for (const n of opcoes) {
    const juros = n > 1 ? compra.jurosMensalPct : 0;
    const extra: Extra = { descricao: compra.descricao, valorCents: compra.valorCents, data: compra.data, accountId: compra.accountId, parcelas: n, jurosMensalPct: juros };
    const p = await projetar(db, userId, { hoje, meses, cenario: o.cenario, extras: [extra] });
    const parcelas = parcelasDaCompra(compra.valorCents, n, juros);
    const total = parcelas.reduce((s, x) => s + x, 0);
    const primeira = card ? faturaDaCompra(compra.data, card.closingDay) : null;
    const venc = (f: string) => (card ? dataVencimento(f, card.closingDay, card.dueDay) : f);
    // O limite fica preso pelo total da compra (não só pela parcela)
    const limiteDepois = card && card.disponivelCents !== null ? card.disponivelCents - total : null;
    resultados.push({
      parcelas: n,
      parcelaCents: parcelas[0]!,
      totalPagoCents: total,
      jurosCents: total - compra.valorCents,
      primeiraFatura: primeira ? venc(primeira) : null,
      ultimaFatura: primeira ? venc(somarMeses(primeira, n - 1)) : null,
      usoReservaExtraCents: Math.max(0, p.usoReservaCents - base.usoReservaCents),
      piorMes: p.maisApertado,
      menorSaldo: p.menorSaldo,
      faltaCaixa: p.faltaCaixa,
      limiteDepoisCents: limiteDepois,
      cabeNoLimite: limiteDepois === null || limiteDepois >= 0,
      porMes: p.meses.map((m) => ({ mes: m.mes, semCents: sobraBase.get(m.mes) ?? 0, comCents: m.sobraCents })),
    });
  }

  // Recomendação pela estratégia: cabe no limite; menos reserva usada; sem juros, mais parcelas preservam liquidez
  const viaveis = resultados.filter((r) => r.cabeNoLimite);
  const ordenadas = [...viaveis].sort(
    (a, b) => a.usoReservaExtraCents - b.usoReservaExtraCents || a.jurosCents - b.jurosCents || (a.jurosCents === 0 && b.jurosCents === 0 ? b.parcelas - a.parcelas : a.parcelas - b.parcelas),
  );
  const melhor = ordenadas[0] ?? null;
  let recomendacao: { tipo: "comprar" | "adiar" | "inviavel"; texto: string; parcelas: number | null };
  if (!melhor) recomendacao = { tipo: "inviavel", texto: "Nenhuma opção cabe no limite disponível do cartão.", parcelas: null };
  else if (melhor.usoReservaExtraCents > 0 && compra.prioridade === "desejo")
    recomendacao = { tipo: "adiar", texto: "É um desejo e qualquer forma de pagamento usa a reserva. Melhor adiar ou juntar antes.", parcelas: melhor.parcelas };
  else
    recomendacao = {
      tipo: "comprar",
      texto:
        melhor.parcelas > 1
          ? `${melhor.parcelas}x${melhor.jurosCents ? "" : " sem juros"}: ${melhor.usoReservaExtraCents ? "é a opção que menos usa a reserva" : "não usa a reserva"} e preserva liquidez.`
          : `À vista: ${melhor.usoReservaExtraCents ? "é a opção que menos usa a reserva" : "não usa a reserva"}.`,
      parcelas: melhor.parcelas,
    };
  return { base: { usoReservaCents: base.usoReservaCents, maisApertado: base.maisApertado }, opcoes: resultados, recomendacao, cartao: card ? { nome: card.name, disponivelCents: card.disponivelCents } : null };
}
