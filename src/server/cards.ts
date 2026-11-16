import { cache } from "react";
import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { categories, installmentPlans, transactions, userSettings } from "@/db/schema";
import type { DB } from "@/db/types";
import {
  cronograma,
  dataFechamento,
  dataVencimento,
  faturaDaCompra,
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

export const listCards = cache(async function listCards(db: DB, userId: string) {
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
        disponivelCents: c.creditLimitCents != null ? c.creditLimitCents - dividaCents : null,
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
export async function createInstallmentPlan(db: DB, userId: string, input: InstallmentInput) {
  const card = await getCard(db, userId, input.accountId);
  if (card.archived) throw new DomainError("Cartão arquivado");
  if (input.categoryId) {
    const [cat] = await db
      .select({ kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.userId, userId), eq(categories.archived, false)));
    if (!cat) throw new DomainError("Categoria não encontrada");
    if (cat.kind === "receita") throw new DomainError("Escolha uma categoria de despesa");
  }
  const primeiraFatura = input.primeiraFatura ?? faturaDaCompra(input.date, card.closingDay);
  const plano = { totalCents: input.totalCents, parcelas: input.parcelas, primeiraFatura, pagasAntes: input.pagasAntes };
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
        notes: input.pagasAntes > 0 ? `Parcelado em ${input.parcelas}x; ${input.pagasAntes} parcela(s) paga(s) antes do app` : `Parcelado em ${input.parcelas}x`,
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
    await audit(tx as unknown as DB, userId, "create", "installment_plan", p!.id, { parcelas: input.parcelas, totalCents: input.totalCents });
    return p!;
  });
}

/** Planos ativos (a despesa ligada não foi excluída). */
export async function listPlans(db: DB, userId: string, cardIds?: string[]) {
  const conds = [eq(installmentPlans.userId, userId), isNull(transactions.deletedAt)];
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
      description: transactions.description,
      date: transactions.date,
      categoryName: categories.name,
    })
    .from(installmentPlans)
    .innerJoin(transactions, eq(transactions.id, installmentPlans.transactionId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(...conds));
}
export type PlanRow = Awaited<ReturnType<typeof listPlans>>[number];

function cronogramaDe(p: PlanRow) {
  return cronograma({ totalCents: p.totalCents, parcelas: p.installments, primeiraFatura: p.firstStatement, pagasAntes: p.paidBefore });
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
export async function getStatement(db: DB, userId: string, cardId: string, mes: string, hoje = todayISO()): Promise<Fatura> {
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
      })
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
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
        parcela: `${parc.numero}/${p.installments}`,
        transactionId: p.transactionId,
        categoria: p.categoryName,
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
    situacao: situacaoFatura({ hoje, fechamento: fim, vencimento: dataVencimento(mes, card.closingDay, card.dueDay), totalCents, pagoCents, fechamentoAnterior: inicio }),
    itens,
  };
}

export function faturaAberta(card: Pick<Card, "closingDay">, hoje = todayISO()): string {
  return faturaDaCompra(hoje, card.closingDay);
}

export const getNetIncome = cache(async function getNetIncome(db: DB, userId: string): Promise<number | null> {
  const [s] = await db.select({ v: userSettings.netIncomeCents }).from(userSettings).where(eq(userSettings.userId, userId));
  return s?.v ?? null;
});

export async function setNetIncome(db: DB, userId: string, cents: number | null) {
  await db
    .insert(userSettings)
    .values({ userId, netIncomeCents: cents })
    .onConflictDoUpdate({ target: userSettings.userId, set: { netIncomeCents: cents, updatedAt: new Date() } });
  await audit(db, userId, "update", "user_settings", null, { netIncome: cents === null ? "removida" : "definida" });
}

/**
 * Renda futura já comprometida com parcelas, por fatura (a partir da próxima a vencer).
 * Só parcelas: compras à vista ainda não lançadas não entram.
 */
export async function commitments(db: DB, userId: string, meses = 6, hoje = todayISO()) {
  const [cards, planos, renda] = await Promise.all([listCards(db, userId), listPlans(db, userId), getNetIncome(db, userId)]);
  const cardById = new Map(cards.map((c) => [c.id, c]));
  // Referência: a fatura aberta do primeiro cartão (ou o mês atual se não houver cartão)
  const inicio = cards[0] ? faturaAberta(cards[0], hoje) : hoje.slice(0, 7);
  const linhas = Array.from({ length: meses }, (_, i) => ({ fatura: somarMeses(inicio, i), parcelasCents: 0 }));
  for (const p of planos) {
    if (!cardById.has(p.accountId)) continue;
    for (const parc of cronogramaDe(p)) {
      const l = linhas.find((x) => x.fatura === parc.fatura);
      if (l) l.parcelasCents += parc.valorCents;
    }
  }
  const restantePorPlano = planos.map((p) => {
    const futuras = cronogramaDe(p).filter((x) => x.fatura >= inicio);
    return { ...p, restantes: futuras.length, restanteCents: futuras.reduce((s, x) => s + x.valorCents, 0), ultima: futuras.at(-1)?.fatura ?? null };
  });
  return {
    rendaCents: renda,
    linhas: linhas.map((l) => ({ ...l, percentual: renda ? Math.round((l.parcelasCents / renda) * 100) : null })),
    planos: restantePorPlano.filter((p) => p.restantes > 0).sort((a, b) => b.restanteCents - a.restanteCents),
    totalFuturoCents: restantePorPlano.reduce((s, p) => s + p.restanteCents, 0),
  };
}

/** Despesas marcadas como recorrentes no cartão (assinaturas), a última de cada estabelecimento. */
export async function listSubscriptions(db: DB, userId: string, cardId: string) {
  const rows = await db
    .select({ id: transactions.id, description: transactions.description, amountCents: transactions.amountCents, date: transactions.date, key: transactions.merchantKey })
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
export async function planOfTransaction(db: DB, userId: string, transactionId: string) {
  const [p] = await db
    .select({ id: installmentPlans.id, installments: installmentPlans.installments })
    .from(installmentPlans)
    .where(and(eq(installmentPlans.userId, userId), eq(installmentPlans.transactionId, transactionId)));
  return p ?? null;
}

