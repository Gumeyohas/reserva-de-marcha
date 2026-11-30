import { and, eq, gte, isNull } from "drizzle-orm";
import { transactions } from "@/db/schema";
import type { DB } from "@/db/types";
import { accountGroup } from "@/lib/accounts";
import { dataVencimento, faturaDaCompra, faturaQueVenceEm, periodoDaFatura, somarMeses, vencimentoUtil } from "@/lib/card";
import { firstBusinessDay, todayISO } from "@/lib/dates";
import { compromissoAtivoNoMes, entraNoCenario, mesesEntre, ocorrenciaNoMes, parcelasDaCompra, type Cenario } from "@/lib/planning";
import { listAccounts } from "./accounts";
import { cronogramaDe, faturaAberta, getStatement, listCards, listPlans, type Card, type Fatura } from "./cards";
import { listCommitments, listPlanned } from "./planning";
import { listSales, reserveTotal } from "./reserve";
import { getSettings } from "./settings";

export type TipoFluxo = "salario" | "receita" | "fatura" | "compromisso" | "previsto" | "pendente" | "simulacao" | "reserva";

export interface ItemFluxo {
  data: string;
  rotulo: string;
  valorCents: number;
  tipo: TipoFluxo;
  /** Valor estimado (verba de gastos livres, simulação de valor desconhecido). */
  estimado?: boolean;
}

export interface FaturaProjetada {
  cartaoId: string;
  cartao: string;
  fatura: string;
  vencimento: string;
  valorCents: number;
  /** Ainda aberta: o valor inclui o que falta gastar da verba e os compromissos do ciclo. */
  aberta: boolean;
  composicao: { rotulo: string; valorCents: number; estimado?: boolean }[];
}

export interface MesProjetado {
  mes: string;
  entradas: ItemFluxo[];
  saidas: ItemFluxo[];
  faturas: FaturaProjetada[];
  entradasCents: number;
  saidasCents: number;
  sobraCents: number;
  /** Entradas extraordinárias que vão direto para a reserva (venda de bem, 13º). */
  paraReservaCents: number;
  /** Itens previstos sem valor definido: a projeção não os conta. */
  desconhecidos: string[];
  /** Dinheiro nas contas livres no fim do mês (o que sobra vira reserva). */
  dinheiroFimCents: number;
}

/** Compra hipotética do simulador: nunca é gravada. */
export interface Extra {
  descricao: string;
  valorCents: number;
  data: string;
  accountId: string;
  parcelas: number;
  jurosMensalPct: number;
}

export interface Opcoes {
  meses?: number;
  hoje?: string;
  cenario?: Cenario;
  extras?: Extra[];
  /** Valor simulado para itens previstos sem valor (id do item → centavos). */
  simulacoes?: Record<string, number>;
  /** Projeta sem a verba de gastos livres (para sugerir o valor dela). */
  semVerba?: boolean;
}

const umDia = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

/**
 * Projeção de caixa mês a mês, por mês de VENCIMENTO, e dia a dia.
 * Sobra do mês = salário + outras entradas − faturas que vencem no mês − compromissos e previstos pagos em conta.
 */
export async function projetar(db: DB, userId: string, o: Opcoes = {}) {
  const hoje = o.hoje ?? todayISO();
  const nMeses = o.meses ?? 12;
  const cenario = o.cenario ?? "provavel";
  const meses = mesesEntre(hoje.slice(0, 7), nMeses);
  const fimHorizonte = `${somarMeses(meses.at(-1)!, 1)}-01`;

  const [settings, contas, cards, planos, compromissos, previstos, vendas, reservaHoje, pendentes] = await Promise.all([
    getSettings(db, userId),
    listAccounts(db, userId),
    listCards(db, userId),
    listPlans(db, userId),
    listCommitments(db, userId),
    listPlanned(db, userId),
    listSales(db, userId),
    reserveTotal(db, userId),
    db
      .select({
        id: transactions.id,
        kind: transactions.kind,
        accountId: transactions.accountId,
        amountCents: transactions.amountCents,
        date: transactions.date,
        description: transactions.description,
        extraordinary: transactions.extraordinary,
      })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), isNull(transactions.deletedAt), eq(transactions.status, "pendente"), gte(transactions.date, `${meses[0]}-01`))),
  ]);

  const livres = new Set(contas.filter((c) => accountGroup(c.type) === "livre").map((c) => c.id));
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const livreHojeCents = contas.filter((c) => livres.has(c.id)).reduce((s, c) => s + c.balanceCents, 0);
  const verbaCartaoId = settings.freeSpendingCardId && cardById.has(settings.freeSpendingCardId) ? settings.freeSpendingCardId : (cards[0]?.id ?? null);
  const verbaCents = o.semVerba ? 0 : (settings.freeSpendingCents ?? 0);

  // Lançamentos futuros no cartão (previstos e simulações), já divididos por fatura
  const noCartao: { cartaoId: string; fatura: string; data: string; rotulo: string; valorCents: number; estimado?: boolean }[] = [];
  const desconhecidosPorMes = new Map<string, string[]>();
  const anotarDesconhecido = (mes: string, rotulo: string) => desconhecidosPorMes.set(mes, [...(desconhecidosPorMes.get(mes) ?? []), rotulo]);

  // Previstos ativos neste cenário
  type Prev = { data: string; rotulo: string; valorCents: number; kind: "despesa" | "receita"; accountId: string | null; parcelas: number; juros: number; reserva: boolean; tipo: TipoFluxo; estimado?: boolean };
  const futuros: Prev[] = [];
  for (const p of previstos) {
    if (p.status === "realizado" || p.status === "cancelado" || p.paidBy) continue;
    if (!entraNoCenario(p.kind, p.certainty, cenario)) continue;
    const sim = o.simulacoes?.[p.id];
    if (p.amountCents === null && sim === undefined) {
      anotarDesconhecido(p.date.slice(0, 7), p.description);
      continue;
    }
    futuros.push({
      data: p.date,
      rotulo: p.description,
      valorCents: p.amountCents ?? sim!,
      kind: p.kind,
      accountId: p.accountId,
      parcelas: p.installments,
      juros: 0,
      reserva: p.toReserve,
      tipo: "previsto",
      estimado: p.amountCents === null,
    });
  }
  for (const e of o.extras ?? []) {
    futuros.push({ data: e.data, rotulo: e.descricao, valorCents: e.valorCents, kind: "despesa", accountId: e.accountId, parcelas: e.parcelas, juros: e.jurosMensalPct, reserva: false, tipo: "simulacao" });
  }
  const emConta: Prev[] = [];
  for (const f of futuros) {
    const card = f.accountId ? cardById.get(f.accountId) : undefined;
    if (card && f.kind === "despesa") {
      const primeira = faturaDaCompra(f.data, card.closingDay);
      parcelasDaCompra(f.valorCents, f.parcelas, f.juros).forEach((v, i) =>
        noCartao.push({
          cartaoId: card.id,
          fatura: somarMeses(primeira, i),
          data: f.data,
          rotulo: f.parcelas > 1 ? `${f.rotulo} (${i + 1}/${f.parcelas})` : f.rotulo,
          valorCents: v,
          estimado: f.estimado,
        }),
      );
    } else {
      // Em conta: parcelas (se houver) mês a mês a partir da data
      parcelasDaCompra(f.valorCents, f.parcelas, f.juros).forEach((v, i) =>
        emConta.push({ ...f, data: i === 0 ? f.data : `${somarMeses(f.data.slice(0, 7), i)}${f.data.slice(7)}`, valorCents: v, rotulo: f.parcelas > 1 ? `${f.rotulo} (${i + 1}/${f.parcelas})` : f.rotulo }),
      );
    }
  }

  // Faturas por mês de vencimento
  const statementCache = new Map<string, Fatura>();
  const st = async (card: Card, fatura: string) => {
    const k = `${card.id}:${fatura}`;
    if (!statementCache.has(k)) statementCache.set(k, await getStatement(db, userId, card.id, fatura, hoje));
    return statementCache.get(k)!;
  };
  const verbaInfo = { fixoCents: settings.freeSpendingCents ?? 0, usadoCents: 0, restanteCents: 0, cartaoId: verbaCartaoId, fechaEm: null as string | null };

  // Verba: o que já foi gasto no ciclo aberto de cada cartão (fora obrigatórios, assinaturas e compromissos)
  for (const card of cards) {
    const aberta = faturaAberta(card, hoje);
    const f = await st(card, aberta);
    const { inicio, fim } = periodoDaFatura(aberta, card.closingDay);
    const valoresCompromisso = compromissos.filter((c) => c.accountId === card.id && c.kind === "despesa").map((c) => c.amountCents);
    for (const it of f.itens) {
      if (it.classe === "obrigatorio" || it.classe === "assinatura") continue;
      if (it.tipo === "parcela" && (!it.data || it.data < inicio)) continue; // parcela de compra antiga
      if (it.tipo === "compra" && valoresCompromisso.some((v) => Math.abs(v - it.valorCents) <= 100)) continue;
      verbaInfo.usadoCents += it.valorCents;
    }
    if (card.id === verbaCartaoId) verbaInfo.fechaEm = fim;
  }
  verbaInfo.restanteCents = Math.max(0, verbaInfo.fixoCents - verbaInfo.usadoCents);

  const faturasPorMes = new Map<string, FaturaProjetada[]>();
  for (const card of cards) {
    const aberta = faturaAberta(card, hoje);
    for (const mes of meses) {
      const fatura = faturaQueVenceEm(mes, card.closingDay, card.dueDay);
      const vencimento = dataVencimento(fatura, card.closingDay, card.dueDay);
      const { inicio, fim } = periodoDaFatura(fatura, card.closingDay);
      const composicao: FaturaProjetada["composicao"] = [];
      let valor = 0;
      const soma = (rotulo: string, v: number, estimado?: boolean) => {
        if (!v) return;
        composicao.push({ rotulo, valorCents: v, estimado });
        valor += v;
      };
      if (fatura <= aberta) {
        const f = await st(card, fatura);
        soma(fatura === aberta ? "Lançado até hoje" : "Fatura fechada", f.totalCents);
      } else {
        let parcelas = 0;
        for (const p of planos) if (p.accountId === card.id) for (const parc of cronogramaDe(p)) if (parc.fatura === fatura) parcelas += parc.valorCents;
        soma("Parcelas", parcelas);
      }
      if (fatura >= aberta) {
        // Compromissos cobrados neste cartão dentro do ciclo, ainda por acontecer
        const f = fatura === aberta ? await st(card, fatura) : null;
        for (const c of compromissos) {
          if (c.accountId !== card.id || c.kind !== "despesa") continue;
          for (const m of [inicio.slice(0, 7), fim.slice(0, 7)]) {
            if (!compromissoAtivoNoMes(c, m)) continue;
            const d = ocorrenciaNoMes(c, m);
            if (d < inicio || d >= fim || d <= hoje) continue;
            if (f && f.itens.some((it) => it.tipo === "compra" && Math.abs(it.valorCents - c.amountCents) <= 100 && (it.data ?? "") >= inicio)) continue;
            soma(c.description, c.amountCents);
          }
        }
        for (const x of noCartao) if (x.cartaoId === card.id && x.fatura === fatura && (fatura > aberta || x.data > hoje)) soma(x.rotulo, x.valorCents, x.estimado);
        if (card.id === verbaCartaoId && verbaCents) soma("Verba de gastos livres", fatura === aberta ? verbaInfo.restanteCents : verbaCents, true);
      }
      if (!valor) continue;
      const lista = faturasPorMes.get(mes) ?? [];
      lista.push({ cartaoId: card.id, cartao: card.name, fatura, vencimento, valorCents: valor, aberta: fatura >= aberta, composicao });
      faturasPorMes.set(mes, lista);
    }
  }

  // Fluxos por data (para o dia a dia) e por mês (para a sobra)
  const resultado: MesProjetado[] = [];
  const eventosDia: { data: string; delta: number; rotulo: string }[] = [];
  const futuro = (d: string) => (d > hoje ? d : umDia(hoje, 1));
  for (const mes of meses) {
    const entradas: ItemFluxo[] = [];
    const saidas: ItemFluxo[] = [];
    let paraReserva = 0;
    if (settings.netIncomeCents) {
      const [y, m] = mes.split("-").map(Number) as [number, number];
      const d = firstBusinessDay(y, m);
      entradas.push({ data: d, rotulo: "Salário", valorCents: settings.netIncomeCents, tipo: "salario" });
      if (d > hoje) eventosDia.push({ data: d, delta: settings.netIncomeCents, rotulo: "Salário" });
    }
    for (const fp of faturasPorMes.get(mes) ?? []) {
      saidas.push({ data: fp.vencimento, rotulo: `Fatura ${fp.cartao}`, valorCents: fp.valorCents, tipo: "fatura", estimado: fp.aberta });
      const util = vencimentoUtil(fp.vencimento);
      if (util >= hoje) {
        const f = statementCache.get(`${fp.cartaoId}:${fp.fatura}`);
        const falta = f ? fp.valorCents - f.pagoCents : fp.valorCents;
        if (falta > 0) eventosDia.push({ data: futuro(util), delta: -falta, rotulo: `Fatura ${fp.cartao}` });
      }
    }
    for (const c of compromissos) {
      if (!livres.has(c.accountId) || !compromissoAtivoNoMes(c, mes)) continue;
      const d = ocorrenciaNoMes(c, mes);
      const item: ItemFluxo = { data: d, rotulo: c.description, valorCents: c.amountCents, tipo: "compromisso" };
      (c.kind === "receita" ? entradas : saidas).push(item);
      if (d > hoje) eventosDia.push({ data: d, delta: c.kind === "receita" ? c.amountCents : -c.amountCents, rotulo: c.description });
    }
    for (const p of emConta) {
      if (p.data.slice(0, 7) !== mes) continue;
      if (p.accountId && !livres.has(p.accountId) && !cardById.has(p.accountId)) continue; // benefício: fora do dinheiro livre
      const item: ItemFluxo = { data: p.data, rotulo: p.rotulo, valorCents: p.valorCents, tipo: p.tipo, estimado: p.estimado };
      if (p.kind === "receita" && p.reserva) paraReserva += p.valorCents;
      else (p.kind === "receita" ? entradas : saidas).push(item);
      eventosDia.push({ data: futuro(p.data), delta: p.kind === "receita" ? p.valorCents : -p.valorCents, rotulo: p.rotulo });
    }
    for (const t of pendentes) {
      if (!t.date || t.date.slice(0, 7) !== mes || !livres.has(t.accountId) || t.kind === "transferencia") continue;
      const item: ItemFluxo = { data: t.date, rotulo: t.description, valorCents: t.amountCents, tipo: "pendente" };
      if (t.kind === "receita" && t.extraordinary) paraReserva += t.amountCents;
      else (t.kind === "receita" ? entradas : saidas).push(item);
      eventosDia.push({ data: futuro(t.date), delta: t.kind === "receita" ? t.amountCents : -t.amountCents, rotulo: t.description });
    }
    for (const v of vendas) {
      if (v.status !== "a_receber" || !v.expectedDate || v.expectedDate.slice(0, 7) !== mes) continue;
      if (!entraNoCenario("receita", "provavel", cenario)) continue;
      paraReserva += v.saleCents;
      eventosDia.push({ data: futuro(v.expectedDate), delta: v.saleCents, rotulo: `Venda: ${v.description}` });
    }
    const entradasCents = entradas.reduce((s, x) => s + x.valorCents, 0);
    const saidasCents = saidas.reduce((s, x) => s + x.valorCents, 0);
    resultado.push({
      mes,
      entradas: entradas.sort((a, b) => a.data.localeCompare(b.data)),
      saidas: saidas.sort((a, b) => a.data.localeCompare(b.data)),
      faturas: faturasPorMes.get(mes) ?? [],
      entradasCents,
      saidasCents,
      sobraCents: entradasCents - saidasCents,
      paraReservaCents: paraReserva,
      desconhecidos: desconhecidosPorMes.get(mes) ?? [],
      dinheiroFimCents: 0,
    });
  }

  // Dia a dia: saldo das contas livres a partir de hoje
  // No mesmo dia, saídas antes das entradas (visão prudente)
  eventosDia.sort((a, b) => a.data.localeCompare(b.data) || a.delta - b.delta);
  let saldo = livreHojeCents;
  let menor = { data: hoje, valorCents: saldo };
  let faltaCaixa: { data: string; valorCents: number } | null = null;
  let tocaReserva: { data: string; valorCents: number } | null = null;
  const serie: { data: string; saldoCents: number }[] = [{ data: hoje, saldoCents: saldo }];
  for (let i = 0; i < eventosDia.length; i++) {
    const e = eventosDia[i]!;
    if (e.data >= fimHorizonte) break;
    saldo += e.delta;
    // Mínimo considera cada movimento (saídas antes das entradas no mesmo dia)
    if (saldo < menor.valorCents) menor = { data: e.data, valorCents: saldo };
    const fimDoDia = eventosDia[i + 1]?.data !== e.data;
    if (!fimDoDia) continue;
    serie.push({ data: e.data, saldoCents: saldo });
    if (saldo < 0 && !faltaCaixa) faltaCaixa = { data: e.data, valorCents: saldo };
    if (reservaHoje > 0 && saldo < reservaHoje && !tocaReserva) tocaReserva = { data: e.data, valorCents: saldo };
  }
  for (const m of resultado) {
    const fimMes = `${somarMeses(m.mes, 1)}-01`;
    const ultimo = serie.filter((x) => x.data < fimMes).at(-1);
    m.dinheiroFimCents = ultimo?.saldoCents ?? livreHojeCents;
  }

  const proximos6 = resultado.slice(0, 6);
  const custoMedio = proximos6.length ? Math.round(proximos6.reduce((s, m) => s + m.saidasCents, 0) / proximos6.length) : 0;
  const maisApertado = resultado.reduce((a, b) => (b.sobraCents < a.sobraCents ? b : a), resultado[0]!);
  const ultimaParcela = planos
    .map((p) => {
      const card = cardById.get(p.accountId);
      const c = cronogramaDe(p).at(-1);
      return card && c ? dataVencimento(c.fatura, card.closingDay, card.dueDay).slice(0, 7) : null;
    })
    .filter((x): x is string => !!x)
    .sort()
    .at(-1);
  const proximoVencimento = [...faturasPorMes.values()]
    .flat()
    .filter((f) => vencimentoUtil(f.vencimento) >= hoje)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];

  return {
    hoje,
    cenario,
    meses: resultado,
    livreHojeCents,
    reservaHojeCents: reservaHoje,
    /** Dinheiro livre de verdade: o das contas menos a reserva protegida. */
    disponivelHojeCents: livreHojeCents - reservaHoje,
    custoMedioCents: custoMedio,
    autonomiaMeses: custoMedio > 0 ? reservaHoje / custoMedio : null,
    maisApertado: maisApertado ? { mes: maisApertado.mes, sobraCents: maisApertado.sobraCents } : null,
    usoReservaCents: resultado.reduce((s, m) => s + (m.sobraCents < 0 ? -m.sobraCents : 0), 0),
    menorSaldo: menor,
    faltaCaixa,
    tocaReserva,
    serie,
    verba: verbaInfo,
    ultimaParcela: ultimaParcela ?? null,
    proximoVencimento: proximoVencimento ? { cartao: proximoVencimento.cartao, vencimento: proximoVencimento.vencimento, valorCents: proximoVencimento.valorCents } : null,
    cartoes: cards.map((c) => ({ id: c.id, nome: c.name, limiteCents: c.creditLimitCents, disponivelCents: c.disponivelCents, dividaCents: c.dividaCents })),
  };
}
export type Projecao = Awaited<ReturnType<typeof projetar>>;
