import { cache } from "react";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  categories,
  installmentPlans,
  transactions,
  userSettings,
  type ExpenseClass,
} from "@/db/schema";
import type { DB } from "@/db/types";
import {
  cronograma,
  dataFechamento,
  dataVencimento,
  faturaDaCompra,
  mesDeVencimento,
  periodoDaFatura,
  restanteCents,
  situacaoFatura,
  somarMeses,
  type SituacaoFatura,
} from "@/lib/card";
import { todayISO } from "@/lib/dates";
import { merchantKey } from "@/lib/merchant";
import type { InstallmentInput } from "@/lib/validation";
import { listAccounts } from "./accounts";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { compensarSaldoConferido } from "./transactions";

const maeCat = alias(categories, "mae_cat");

export const listCards = cache(async function listCards(
  db: DB,
  userId: string,
) {
  const contas = await listAccounts(db, userId);
  return contas
    .filter((c) => c.type === "cartao_credito" && c.closingDay && c.dueDay)
    .map((c) => {
      const dividaCents = Math.max(0, -c.balanceCents);
      return {
        ...c,
        closingDay: c.closingDay!,
        dueDay: c.dueDay!,
        dividaCents,
        disponivelCents:
          c.creditLimitCents != null ? c.creditLimitCents - dividaCents : null,
      };
    });
});
export type Card = Awaited<ReturnType<typeof listCards>>[number];

async function getCard(db: DB, userId: string, cardId: string): Promise<Card> {
  const card = (await listCards(db, userId)).find((c) => c.id === cardId);
  if (!card) throw new DomainError("Cartão não encontrado");
  return card;
}

/** Registra uma compra parcelada: uma despesa (o que ainda será cobrado) + o plano das parcelas. */
export async function createInstallmentPlan(
  db: DB,
  userId: string,
  input: InstallmentInput,
) {
  const card = await getCard(db, userId, input.accountId);
  if (card.archived) throw new DomainError("Cartão arquivado");
  if (input.categoryId) {
    const [cat] = await db
      .select({ kind: categories.kind })
      .from(categories)
      .where(
        and(
          eq(categories.id, input.categoryId),
          eq(categories.userId, userId),
          eq(categories.archived, false),
        ),
      );
    if (!cat) throw new DomainError("Categoria não encontrada");
    if (cat.kind === "receita")
      throw new DomainError("Escolha uma categoria de despesa");
  }
  const primeiraFatura =
    input.primeiraFatura ?? faturaDaCompra(input.date, card.closingDay);
  const plano = {
    totalCents: input.totalCents,
    parcelas: input.parcelas,
    primeiraFatura,
    pagasAntes: input.pagasAntes,
  };
  const restante = restanteCents(plano);

  return db.transaction(async (tx) => {
    const [t] = await tx
      .insert(transactions)
      .values({
        userId,
        kind: "despesa",
        accountId: card.id,
        amountCents: restante,
        date: input.date,
        description: input.description,
        merchantKey: merchantKey(input.description),
        categoryId: input.categoryId,
        paymentMethod: "credito",
        notes:
          input.pagasAntes > 0
            ? `Parcelado em ${input.parcelas}x; ${input.pagasAntes} parcela(s) paga(s) antes do app`
            : `Parcelado em ${input.parcelas}x`,
      })
      .returning();
    const [p] = await tx
      .insert(installmentPlans)
      .values({
        userId,
        accountId: card.id,
        transactionId: t!.id,
        totalCents: input.totalCents,
        installments: input.parcelas,
        firstStatement: primeiraFatura,
        paidBefore: input.pagasAntes,
      })
      .returning();
    // Compra antiga registrada depois do saldo conferido: o saldo de hoje não muda
    await compensarSaldoConferido(tx as unknown as DB, userId, t!, 1);
    await audit(
      tx as unknown as DB,
      userId,
      "create",
      "installment_plan",
      p!.id,
      { parcelas: input.parcelas, totalCents: input.totalCents },
    );
    return p!;
  });
}

/** Planos ativos (a despesa ligada não foi excluída). */
/**
 * Antecipa as parcelas restantes: todas entram na fatura escolhida de uma vez, com desconto opcional.
 * A dívida do cartão cai pelo valor do desconto.
 */
export async function anteciparParcelas(
  db: DB,
  userId: string,
  planId: string,
  fatura: string,
  descontoCents = 0,
) {
  const [p] = await db
    .select()
    .from(installmentPlans)
    .where(
      and(eq(installmentPlans.id, planId), eq(installmentPlans.userId, userId)),
    );
  if (!p) throw new DomainError("Parcelamento não encontrado");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(fatura))
    throw new DomainError("Fatura inválida");
  if (descontoCents < 0) throw new DomainError("Desconto inválido");
  const restantes = cronograma({
    totalCents: p.totalCents,
    parcelas: p.installments,
    primeiraFatura: p.firstStatement,
    pagasAntes: p.paidBefore,
  }).filter((x) => x.fatura >= fatura);
  if (restantes.length === 0)
    throw new DomainError("Não há parcelas a antecipar a partir dessa fatura");
  const soma = restantes.reduce((s, x) => s + x.valorCents, 0);
  if (descontoCents >= soma)
    throw new DomainError(
      "O desconto precisa ser menor que o valor das parcelas",
    );
  const descontoAntes = p.settledDiscountCents;
  await db.transaction(async (tx) => {
    await tx
      .update(installmentPlans)
      .set({
        settledStatement: fatura,
        settledDiscountCents: descontoCents,
        updatedAt: new Date(),
      })
      .where(eq(installmentPlans.id, p.id));
    await trocarValorDaCompra(
      tx as unknown as DB,
      userId,
      p.transactionId,
      (v) => v + descontoAntes - descontoCents,
    );
  });
  await audit(db, userId, "update", "installment_plan", p.id, {
    antecipada: fatura,
    descontoCents,
    parcelas: restantes.length,
  });
}

/** Muda o valor da despesa ligada ao parcelamento, mantendo o saldo de hoje se ela é anterior ao saldo conferido. */
async function trocarValorDaCompra(
  db: DB,
  userId: string,
  transactionId: string,
  novo: (atual: number) => number,
) {
  const [t] = await db
    .select()
    .from(transactions)
    .where(
      and(eq(transactions.id, transactionId), eq(transactions.userId, userId)),
    );
  if (!t) throw new DomainError("Compra não encontrada");
  const valor = novo(t.amountCents);
  await compensarSaldoConferido(db, userId, t, -1);
  await db
    .update(transactions)
    .set({ amountCents: valor, updatedAt: new Date() })
    .where(eq(transactions.id, t.id));
  await compensarSaldoConferido(db, userId, { ...t, amountCents: valor }, 1);
}

/** Corrige quantas parcelas já tinham sido pagas antes do app (as demais voltam para as faturas). */
export async function corrigirPagasAntes(
  db: DB,
  userId: string,
  planId: string,
  pagasAntes: number,
) {
  const [p] = await db
    .select()
    .from(installmentPlans)
    .where(
      and(eq(installmentPlans.id, planId), eq(installmentPlans.userId, userId)),
    );
  if (!p) throw new DomainError("Parcelamento não encontrado");
  if (
    !Number.isInteger(pagasAntes) ||
    pagasAntes < 0 ||
    pagasAntes >= p.installments
  )
    throw new DomainError(`Informe de 0 a ${p.installments - 1} parcelas`);
  if (p.settledStatement)
    throw new DomainError(
      "Esse parcelamento foi antecipado; exclua e cadastre de novo para corrigir",
    );
  const antes = restanteCents({
    totalCents: p.totalCents,
    parcelas: p.installments,
    primeiraFatura: p.firstStatement,
    pagasAntes: p.paidBefore,
  });
  const depois = restanteCents({
    totalCents: p.totalCents,
    parcelas: p.installments,
    primeiraFatura: p.firstStatement,
    pagasAntes,
  });
  await db.transaction(async (tx) => {
    await tx
      .update(installmentPlans)
      .set({ paidBefore: pagasAntes, updatedAt: new Date() })
      .where(eq(installmentPlans.id, p.id));
    await trocarValorDaCompra(
      tx as unknown as DB,
      userId,
      p.transactionId,
      (v) => v - antes + depois,
    );
  });
  await audit(db, userId, "update", "installment_plan", p.id, {
    pagasAntes: { de: p.paidBefore, para: pagasAntes },
  });
}

export async function listPlans(db: DB, userId: string, cardIds?: string[]) {
  const conds = [
    eq(installmentPlans.userId, userId),
    isNull(transactions.deletedAt),
  ];
  if (cardIds?.length) conds.push(inArray(installmentPlans.accountId, cardIds));
  return db
    .select({
      id: installmentPlans.id,
      accountId: installmentPlans.accountId,
      transactionId: installmentPlans.transactionId,
      totalCents: installmentPlans.totalCents,
      installments: installmentPlans.installments,
      firstStatement: installmentPlans.firstStatement,
      paidBefore: installmentPlans.paidBefore,
      settledStatement: installmentPlans.settledStatement,
      settledDiscountCents: installmentPlans.settledDiscountCents,
      description: transactions.description,
      date: transactions.date,
      categoryName: categories.name,
      categoryId: transactions.categoryId,
      classe: sql<ExpenseClass | null>`coalesce(${categories.expenseClass}, ${maeCat.expenseClass})`,
    })
    .from(installmentPlans)
    .innerJoin(
      transactions,
      eq(transactions.id, installmentPlans.transactionId),
    )
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(maeCat, eq(maeCat.id, categories.parentId))
    .where(and(...conds));
}
export type PlanRow = Awaited<ReturnType<typeof listPlans>>[number];

export function cronogramaDe(p: PlanRow) {
  return cronograma({
    totalCents: p.totalCents,
    parcelas: p.installments,
    primeiraFatura: p.firstStatement,
    pagasAntes: p.paidBefore,
    quitadaEm: p.settledStatement,
    descontoCents: p.settledDiscountCents,
  });
}

export interface ItemFatura {
  id: string;
  descricao: string;
  data: string | null;
  valorCents: number;
  tipo: "compra" | "parcela" | "estorno";
  parcela?: string;
  transactionId: string;
  categoria: string | null;
  /** Classe da categoria (ou da categoria mãe). */
  classe?: ExpenseClass | null;
}

export interface Fatura {
  mes: string;
  fechamento: string;
  vencimento: string;
  totalCents: number;
  pagoCents: number;
  situacao: SituacaoFatura;
  itens: ItemFatura[];
}

/**
 * Monta a fatura: compras à vista do período + parcelas que caem nela − estornos.
 * Pagamentos = transferências para o cartão entre o fechamento desta fatura e o da próxima.
 */
export async function getStatement(
  db: DB,
  userId: string,
  cardId: string,
  mes: string,
  hoje = todayISO(),
): Promise<Fatura> {
  const card = await getCard(db, userId, cardId);
  const { inicio, fim } = periodoDaFatura(mes, card.closingDay);
  const proximoFechamento = dataFechamento(somarMeses(mes, 1), card.closingDay);
  const planos = await listPlans(db, userId, [cardId]);
  const idsDePlanos = new Set(planos.map((p) => p.transactionId));

  const [movs, pagamentos] = await Promise.all([
    db
      .select({
        id: transactions.id,
        kind: transactions.kind,
        description: transactions.description,
        date: transactions.date,
        amountCents: transactions.amountCents,
        categoria: categories.name,
        classe: sql<ExpenseClass | null>`coalesce(${categories.expenseClass}, ${maeCat.expenseClass})`,
      })
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
      .leftJoin(maeCat, eq(maeCat.id, categories.parentId))
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.accountId, cardId),
          isNull(transactions.deletedAt),
          inArray(transactions.kind, ["despesa", "receita"]),
          gte(transactions.date, inicio),
          lt(transactions.date, fim),
        ),
      ),
    db
      .select({ amountCents: transactions.amountCents })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.toAccountId, cardId),
          eq(transactions.kind, "transferencia"),
          eq(transactions.status, "pago"),
          isNull(transactions.deletedAt),
          gte(transactions.date, fim),
          lt(transactions.date, proximoFechamento),
        ),
      ),
  ]);

  const itens: ItemFatura[] = [];
  for (const m of movs) {
    if (idsDePlanos.has(m.id)) continue; // parceladas entram pelas parcelas
    itens.push({
      id: m.id,
      descricao: m.description,
      data: m.date,
      valorCents: m.kind === "receita" ? -m.amountCents : m.amountCents,
      tipo: m.kind === "receita" ? "estorno" : "compra",
      transactionId: m.id,
      categoria: m.categoria,
      classe: m.classe,
    });
  }
  for (const p of planos) {
    for (const parc of cronogramaDe(p)) {
      if (parc.fatura !== mes) continue;
      itens.push({
        id: `${p.id}-${parc.numero}`,
        descricao: p.description,
        data: p.date,
        valorCents: parc.valorCents,
        tipo: "parcela",
        parcela: parc.antecipadas
          ? `${parc.numero} a ${p.installments} (antecipadas)`
          : `${parc.numero}/${p.installments}`,
        transactionId: p.transactionId,
        categoria: p.categoryName,
        classe: p.classe,
      });
    }
  }
  itens.sort((a, b) => (a.data ?? "").localeCompare(b.data ?? ""));
  const totalCents = itens.reduce((s, i) => s + i.valorCents, 0);
  const pagoCents = pagamentos.reduce((s, p) => s + p.amountCents, 0);
  return {
    mes,
    fechamento: fim,
    vencimento: dataVencimento(mes, card.closingDay, card.dueDay),
    totalCents,
    pagoCents,
    situacao: situacaoFatura({
      hoje,
      fechamento: fim,
      vencimento: dataVencimento(mes, card.closingDay, card.dueDay),
      totalCents,
      pagoCents,
      fechamentoAnterior: inicio,
    }),
    itens,
  };
}

export function faturaAberta(
  card: Pick<Card, "closingDay">,
  hoje = todayISO(),
): string {
  return faturaDaCompra(hoje, card.closingDay);
}

export const getNetIncome = cache(async function getNetIncome(
  db: DB,
  userId: string,
): Promise<number | null> {
  const [s] = await db
    .select({ v: userSettings.netIncomeCents })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return s?.v ?? null;
});

export async function setNetIncome(
  db: DB,
  userId: string,
  cents: number | null,
) {
  await db
    .insert(userSettings)
    .values({ userId, netIncomeCents: cents })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { netIncomeCents: cents, updatedAt: new Date() },
    });
  await audit(db, userId, "update", "user_settings", null, {
    netIncome: cents === null ? "removida" : "definida",
  });
}

/**
 * Renda futura já comprometida com parcelas, por fatura (a partir da próxima a vencer).
 * Só parcelas: compras à vista ainda não lançadas não entram.
 */
/**
 * Parcelas por mês de VENCIMENTO (como o banco chama a fatura), do mês atual em diante,
 * e o que falta de cada parcelamento.
 */
export async function commitments(
  db: DB,
  userId: string,
  meses = 6,
  hoje = todayISO(),
) {
  const [cards, planos, renda] = await Promise.all([
    listCards(db, userId),
    listPlans(db, userId),
    getNetIncome(db, userId),
  ]);
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const inicio = hoje.slice(0, 7);
  const linhas = Array.from({ length: meses }, (_, i) => ({
    mes: somarMeses(inicio, i),
    parcelasCents: 0,
  }));
  const restantePorPlano = [];
  for (const p of planos) {
    const card = cardById.get(p.accountId);
    if (!card) continue;
    const aberta = faturaAberta(card, hoje);
    const venc = (f: string) =>
      mesDeVencimento(f, card.closingDay, card.dueDay);
    const parcelas = cronogramaDe(p);
    for (const parc of parcelas) {
      const l = linhas.find((x) => x.mes === venc(parc.fatura));
      if (l) l.parcelasCents += parc.valorCents;
    }
    // Ainda por cobrar: da fatura aberta em diante
    const futuras = parcelas.filter((x) => x.fatura >= aberta);
    restantePorPlano.push({
      ...p,
      restantes: futuras.length,
      restanteCents: futuras.reduce((s, x) => s + x.valorCents, 0),
      ultima: parcelas.at(-1) ? venc(parcelas.at(-1)!.fatura) : null,
    });
  }
  return {
    rendaCents: renda,
    linhas: linhas.map((l) => ({
      ...l,
      percentual: renda ? Math.round((l.parcelasCents / renda) * 100) : null,
    })),
    planos: restantePorPlano
      .filter((p) => p.restantes > 0)
      .sort((a, b) => b.restanteCents - a.restanteCents),
    totalFuturoCents: restantePorPlano.reduce((s, p) => s + p.restanteCents, 0),
  };
}

/** Despesas marcadas como recorrentes no cartão (assinaturas), a última de cada estabelecimento. */
export async function listSubscriptions(
  db: DB,
  userId: string,
  cardId: string,
) {
  const rows = await db
    .select({
      id: transactions.id,
      description: transactions.description,
      amountCents: transactions.amountCents,
      date: transactions.date,
      key: transactions.merchantKey,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.accountId, cardId),
        eq(transactions.recurring, true),
        eq(transactions.kind, "despesa"),
        isNull(transactions.deletedAt),
      ),
    );
  const porLoja = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = r.key ?? r.description;
    const atual = porLoja.get(k);
    if (!atual || (r.date ?? "") > (atual.date ?? "")) porLoja.set(k, r);
  }
  return [...porLoja.values()].sort((a, b) => b.amountCents - a.amountCents);
}

/** Usado ao editar um lançamento: compras parceladas são alteradas pelo parcelamento. */
export async function planOfTransaction(
  db: DB,
  userId: string,
  transactionId: string,
) {
  const [p] = await db
    .select({
      id: installmentPlans.id,
      installments: installmentPlans.installments,
    })
    .from(installmentPlans)
    .where(
      and(
        eq(installmentPlans.userId, userId),
        eq(installmentPlans.transactionId, transactionId),
      ),
    );
  return p ?? null;
}
