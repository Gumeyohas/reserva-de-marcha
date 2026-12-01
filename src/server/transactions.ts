import { cache } from "react";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { accounts, attachments, categories, installmentPlans, merchantRules, reimbursements, transactions, type TransactionKind } from "@/db/schema";
import type { DB } from "@/db/types";
import { cronograma, mesDeVencimento } from "@/lib/card";
import { merchantKey, sugerirCategoria, type Sugestao } from "@/lib/merchant";
import type { TransactionInput } from "@/lib/validation";
import { audit } from "./audit";
import { DomainError } from "./errors";

const destino = alias(accounts, "destino");

export interface ListFilters {
  /** "AAAA-MM", ou "sem-data" para lançamentos sem data. */
  mes?: string;
  accountId?: string;
  kind?: TransactionKind;
  aConfirmar?: boolean;
  busca?: string;
}

export function intervaloDoMes(mes: string): { inicio: string; fim: string } {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const fimY = m === 12 ? y + 1 : y;
  const fimM = m === 12 ? 1 : m + 1;
  return { inicio: `${mes}-01`, fim: `${fimY}-${String(fimM).padStart(2, "0")}-01` };
}

export async function listTransactions(db: DB, userId: string, f: ListFilters = {}) {
  const conds = [eq(transactions.userId, userId), isNull(transactions.deletedAt)];
  if (f.mes === "sem-data") conds.push(isNull(transactions.date));
  else if (f.mes && /^\d{4}-\d{2}$/.test(f.mes)) {
    const { inicio, fim } = intervaloDoMes(f.mes);
    conds.push(gte(transactions.date, inicio), lt(transactions.date, fim));
  }
  if (f.accountId) conds.push(or(eq(transactions.accountId, f.accountId), eq(transactions.toAccountId, f.accountId))!);
  if (f.kind) conds.push(eq(transactions.kind, f.kind));
  if (f.aConfirmar) conds.push(eq(transactions.confirmation, "a_confirmar"));
  if (f.busca?.trim()) {
    const termo = `%${f.busca.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(or(ilike(transactions.description, termo), ilike(transactions.notes, termo))!);
  }

  return db
    .select({
      id: transactions.id,
      kind: transactions.kind,
      amountCents: transactions.amountCents,
      date: transactions.date,
      description: transactions.description,
      status: transactions.status,
      confirmation: transactions.confirmation,
      recurring: transactions.recurring,
      paymentMethod: transactions.paymentMethod,
      notes: transactions.notes,
      accountId: transactions.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      toAccountId: transactions.toAccountId,
      toAccountName: destino.name,
      categoryId: transactions.categoryId,
      categoryName: categories.name,
      categoryColor: categories.color,
      reimbursesId: transactions.reimbursesId,
      anexos: sql<number>`(select count(*)::int from ${attachments} where ${attachments.transactionId} = ${transactions.id})`,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(destino, eq(destino.id, transactions.toAccountId))
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(...conds))
    .orderBy(sql`${transactions.date} desc nulls last`, desc(transactions.createdAt))
    .limit(500);
}

export type TransactionRow = Awaited<ReturnType<typeof listTransactions>>[number];

export async function getTransaction(db: DB, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId), isNull(transactions.deletedAt)));
  if (!row) throw new DomainError("Lançamento não encontrado");
  return row;
}

/** Confere se contas e categoria são do usuário e combinam com o tipo do lançamento. */
async function validarReferencias(db: DB, userId: string, input: TransactionInput) {
  const ids = [input.accountId, ...(input.toAccountId ? [input.toAccountId] : [])];
  const contas = await db
    .select({ id: accounts.id, archived: accounts.archived })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)));
  if (contas.length !== new Set(ids).size) throw new DomainError("Conta não encontrada");
  if (contas.some((c) => c.archived)) throw new DomainError("Conta arquivada: reative-a para lançar");

  if (input.categoryId) {
    const [cat] = await db
      .select({ kind: categories.kind, archived: categories.archived })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.userId, userId)));
    if (!cat) throw new DomainError("Categoria não encontrada");
    if (cat.archived) throw new DomainError("Categoria arquivada");
    if (input.kind === "receita" && cat.kind !== "receita") throw new DomainError("Escolha uma categoria de receita");
    if (input.kind === "despesa" && cat.kind === "receita") throw new DomainError("Escolha uma categoria de despesa");
  }
}

/** Aprende: este estabelecimento passa a sugerir esta categoria. */
export async function aprender(db: DB, userId: string, key: string | null, categoryId: string | null) {
  if (!key || !categoryId) return;
  await db
    .insert(merchantRules)
    .values({ userId, merchantKey: key, categoryId })
    .onConflictDoUpdate({
      target: [merchantRules.userId, merchantRules.merchantKey],
      set: {
        hits: sql`case when ${merchantRules.categoryId} = excluded.category_id then ${merchantRules.hits} + 1 else 1 end`,
        categoryId: sql`excluded.category_id`,
        updatedAt: new Date(),
      },
    });
}

function valores(userId: string, input: TransactionInput) {
  const key = input.kind === "transferencia" ? null : merchantKey(input.description);
  return {
    userId,
    kind: input.kind,
    accountId: input.accountId,
    toAccountId: input.kind === "transferencia" ? input.toAccountId : null,
    amountCents: input.amount,
    date: input.date,
    description: input.description,
    merchantKey: key,
    categoryId: input.kind === "transferencia" ? null : input.categoryId,
    paymentMethod: input.paymentMethod,
    status: input.status,
    confirmation: input.aConfirmar ? ("a_confirmar" as const) : ("confirmado" as const),
    recurring: input.recurring,
    notes: input.notes,
  };
}

type Efeito = { kind: string; accountId: string; toAccountId: string | null; amountCents: number; date: string | null; status: string };

/**
 * Saldo conferido: quem informa "o saldo de hoje" numa conta já tem nele tudo o que aconteceu ANTES desse dia.
 * Um lançamento antigo registrado depois não pode mexer no saldo de novo — o saldo inicial compensa.
 * `sinal` +1 ao criar, −1 ao excluir (desfaz a compensação).
 */
export async function compensarSaldoConferido(db: DB, userId: string, t: Efeito, sinal: 1 | -1) {
  if (!t.date || t.status !== "pago") return;
  const efeitos: [string, number][] =
    t.kind === "receita" ? [[t.accountId, t.amountCents]] : t.kind === "despesa" ? [[t.accountId, -t.amountCents]] : [[t.accountId, -t.amountCents], [t.toAccountId!, t.amountCents]];
  for (const [accountId, efeito] of efeitos) {
    await db
      .update(accounts)
      .set({ openingBalanceCents: sql`${accounts.openingBalanceCents} - ${sinal * efeito}`, updatedAt: new Date() })
      .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId), sql`${accounts.openingDate} is not null and ${t.date}::date < ${accounts.openingDate}`));
  }
}

export async function createTransaction(db: DB, userId: string, input: TransactionInput) {
  await validarReferencias(db, userId, input);
  const v = valores(userId, input);
  const [row] = await db.insert(transactions).values(v).returning();
  await compensarSaldoConferido(db, userId, row!, 1);
  await aprender(db, userId, v.merchantKey, v.categoryId);
  await audit(db, userId, "create", "transaction", row!.id, { kind: v.kind, amountCents: v.amountCents });
  return row!;
}

export async function updateTransaction(db: DB, userId: string, id: string, input: TransactionInput) {
  const atual = await getTransaction(db, userId, id);
  const [plano] = await db
    .select({ id: installmentPlans.id })
    .from(installmentPlans)
    .where(and(eq(installmentPlans.userId, userId), eq(installmentPlans.transactionId, id)));
  if (
    plano &&
    (input.kind !== atual.kind || input.accountId !== atual.accountId || input.amount !== atual.amountCents || input.date !== atual.date)
  ) {
    throw new DomainError("Compra parcelada: valor, data e cartão são definidos pelo parcelamento. Exclua e registre de novo para mudar.");
  }
  await validarReferencias(db, userId, input);
  const v = valores(userId, input);
  await compensarSaldoConferido(db, userId, atual, -1);
  const [novo] = await db
    .update(transactions)
    .set({ ...v, updatedAt: new Date() })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
    .returning();
  await compensarSaldoConferido(db, userId, novo!, 1);
  await aprender(db, userId, v.merchantKey, v.categoryId);
  await audit(db, userId, "update", "transaction", id, { kind: v.kind, amountCents: v.amountCents });
}

/** Exclusão lógica: o lançamento some das telas e do saldo, mas continua no banco e na auditoria. */
export async function deleteTransaction(db: DB, userId: string, id: string) {
  const atual = await getTransaction(db, userId, id);
  if (atual.reimbursesId) {
    // Apagar o crédito do reembolso devolve o pedido para "enviado"
    await db
      .update(reimbursements)
      .set({ status: "enviado", receivedCents: null, receivedDate: null, creditId: null, updatedAt: new Date() })
      .where(and(eq(reimbursements.userId, userId), eq(reimbursements.creditId, id)));
  }
  await db
    .update(transactions)
    .set({ deletedAt: new Date() })
    .where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
  await compensarSaldoConferido(db, userId, atual, -1);
  await audit(db, userId, "archive", "transaction", id);
}

export async function suggestCategory(db: DB, userId: string, description: string): Promise<Sugestao | null> {
  const [regras, cats] = await Promise.all([
    db
      .select({ merchantKey: merchantRules.merchantKey, categoryId: merchantRules.categoryId, hits: merchantRules.hits })
      .from(merchantRules)
      .where(eq(merchantRules.userId, userId)),
    db
      .select({ id: categories.id, name: categories.name, archived: categories.archived })
      .from(categories)
      .where(eq(categories.userId, userId))
      .orderBy(asc(categories.sortOrder)),
  ]);
  return sugerirCategoria(description, regras, cats);
}

/**
 * Variação de saldo por conta, somando os lançamentos pagos.
 * Despesa e transferência saem da origem; receita e transferência entram no destino.
 */
export const balanceDeltas = cache(async function balanceDeltas(db: DB, userId: string): Promise<Map<string, number>> {
  const base = and(eq(transactions.userId, userId), isNull(transactions.deletedAt), eq(transactions.status, "pago"));
  const [origem, entrada] = await Promise.all([
    db
      .select({
        id: transactions.accountId,
        total: sql<string>`sum(case when ${transactions.kind} = 'receita' then ${transactions.amountCents} else -${transactions.amountCents} end)`,
      })
      .from(transactions)
      .where(base)
      .groupBy(transactions.accountId),
    db
      .select({ id: transactions.toAccountId, total: sql<string>`sum(${transactions.amountCents})` })
      .from(transactions)
      .where(and(base, eq(transactions.kind, "transferencia")))
      .groupBy(transactions.toAccountId),
  ]);
  const m = new Map<string, number>();
  for (const r of [...origem, ...entrada]) if (r.id) m.set(r.id, (m.get(r.id) ?? 0) + Number(r.total));
  return m;
});

export interface ResumoMes {
  receitasCents: number;
  despesasCents: number;
  transferidoCents: number;
  aConfirmar: number;
  semData: number;
  /** Reembolsos recebidos que compensam despesas deste mês (já descontados de despesasCents). */
  reembolsadoCents: number;
  /** Parte das despesas que são parcelas de compras parceladas (a fatura delas vence neste mês). */
  parcelasCents: number;
  /** Receitas extraordinárias (venda de bens, 13º): fora de receitasCents. */
  extraordinariasCents: number;
  /** Seus gastos em contas de outras pessoas (fora de despesasCents). */
  pagoPorTerceirosCents: number;
  porCategoria: { id: string | null; nome: string; cor: string; totalCents: number }[];
}

/** Totais de um mês (lançamentos pagos e pendentes com data no mês). Despesas agrupadas pela categoria principal. */
export async function monthSummary(db: DB, userId: string, mes: string): Promise<ResumoMes> {
  const { inicio, fim } = intervaloDoMes(mes);
  const doMesTodas = and(eq(transactions.userId, userId), isNull(transactions.deletedAt), gte(transactions.date, inicio), lt(transactions.date, fim));
  // Contas de outras pessoas (ex.: do pai) ficam fora das despesas, receitas e do orçamento
  const deTerceiros = sql`${transactions.accountId} in (select ${accounts.id} from ${accounts} where ${accounts.userId} = ${userId} and ${accounts.type}::text = 'terceiros')`;
  // Compra parcelada conta pela PARCELA do mês (fatura que vence nele), não pelo total na data da compra
  const naoParcelada = sql`${transactions.id} not in (select ${installmentPlans.transactionId} from ${installmentPlans} where ${installmentPlans.userId} = ${userId})`;
  const doMes = and(doMesTodas, sql`not (${deTerceiros})`, naoParcelada);
  const mae = alias(categories, "mae");
  const orig = alias(transactions, "orig");
  const [totais, cats, pend, reemb, terceiros, extra, parcelas] = await Promise.all([
    db
      .select({ kind: transactions.kind, total: sql<string>`sum(${transactions.amountCents})` })
      .from(transactions)
      // Crédito de reembolso não é receita: ele compensa a despesa (abaixo); receita extraordinária fica à parte
      .where(and(doMes, isNull(transactions.reimbursesId), eq(transactions.extraordinary, false)))
      .groupBy(transactions.kind),
    db
      .select({
        id: sql<string | null>`coalesce(${mae.id}, ${categories.id})`,
        nome: sql<string | null>`coalesce(${mae.name}, ${categories.name})`,
        cor: sql<string | null>`coalesce(${mae.color}, ${categories.color})`,
        total: sql<string>`sum(${transactions.amountCents})`,
      })
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
      .leftJoin(mae, eq(mae.id, categories.parentId))
      .where(and(doMes, eq(transactions.kind, "despesa")))
      .groupBy(sql`1, 2, 3`)
      .orderBy(sql`4 desc`),
    db
      .select({
        aConfirmar: sql<number>`count(*) filter (where ${transactions.confirmation} = 'a_confirmar')::int`,
        semData: sql<number>`count(*) filter (where ${transactions.date} is null)::int`,
      })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), isNull(transactions.deletedAt))),
    // Reembolsos cuja despesa original é deste mês, pela categoria da despesa
    db
      .select({
        id: sql<string | null>`coalesce(${mae.id}, ${categories.id})`,
        total: sql<string>`sum(${transactions.amountCents})`,
      })
      .from(transactions)
      .innerJoin(orig, eq(orig.id, transactions.reimbursesId))
      .leftJoin(categories, eq(categories.id, orig.categoryId))
      .leftJoin(mae, eq(mae.id, categories.parentId))
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          eq(transactions.status, "pago"),
          isNull(orig.deletedAt),
          gte(orig.date, inicio),
          lt(orig.date, fim),
        ),
      )
      .groupBy(sql`1`),
    db
      .select({ total: sql<string>`coalesce(sum(${transactions.amountCents}), 0)` })
      .from(transactions)
      .where(and(doMesTodas, eq(transactions.kind, "despesa"), deTerceiros)),
    db
      .select({ total: sql<string>`coalesce(sum(${transactions.amountCents}), 0)` })
      .from(transactions)
      .where(and(doMes, eq(transactions.kind, "receita"), eq(transactions.extraordinary, true))),
    db
      .select({
        totalCents: installmentPlans.totalCents,
        installments: installmentPlans.installments,
        firstStatement: installmentPlans.firstStatement,
        paidBefore: installmentPlans.paidBefore,
        settledStatement: installmentPlans.settledStatement,
        settledDiscountCents: installmentPlans.settledDiscountCents,
        closingDay: accounts.closingDay,
        dueDay: accounts.dueDay,
        catId: sql<string | null>`coalesce(${mae.id}, ${categories.id})`,
        catNome: sql<string | null>`coalesce(${mae.name}, ${categories.name})`,
        catCor: sql<string | null>`coalesce(${mae.color}, ${categories.color})`,
      })
      .from(installmentPlans)
      .innerJoin(transactions, eq(transactions.id, installmentPlans.transactionId))
      .innerJoin(accounts, eq(accounts.id, installmentPlans.accountId))
      .leftJoin(categories, eq(categories.id, transactions.categoryId))
      .leftJoin(mae, eq(mae.id, categories.parentId))
      .where(and(eq(installmentPlans.userId, userId), isNull(transactions.deletedAt))),
  ]);
  // Parcelas cuja fatura vence neste mês
  const parcelasPorCat = new Map<string | null, { nome: string | null; cor: string | null; total: number }>();
  let parcelasCents = 0;
  for (const p of parcelas) {
    if (!p.closingDay || !p.dueDay) continue;
    for (const parc of cronograma({ totalCents: p.totalCents, parcelas: p.installments, primeiraFatura: p.firstStatement, pagasAntes: p.paidBefore, quitadaEm: p.settledStatement, descontoCents: p.settledDiscountCents })) {
      if (mesDeVencimento(parc.fatura, p.closingDay, p.dueDay) !== mes) continue;
      parcelasCents += parc.valorCents;
      const atual = parcelasPorCat.get(p.catId) ?? { nome: p.catNome, cor: p.catCor, total: 0 };
      atual.total += parc.valorCents;
      parcelasPorCat.set(p.catId, atual);
    }
  }
  for (const [id, v] of parcelasPorCat) {
    const c = cats.find((x) => x.id === id);
    if (c) c.total = String(Number(c.total) + v.total);
    else cats.push({ id, nome: v.nome, cor: v.cor, total: String(v.total) });
  }
  const t = Object.fromEntries(totais.map((r) => [r.kind, Number(r.total)]));
  const reembPorCat = new Map(reemb.map((r) => [r.id, Number(r.total)]));
  const reembolsadoCents = reemb.reduce((s, r) => s + Number(r.total), 0);
  const porCategoria = cats
    .map((c) => ({
      id: c.id,
      nome: c.nome ?? "Sem categoria",
      cor: c.cor ?? "#5A6470",
      totalCents: Math.max(0, Number(c.total) - (reembPorCat.get(c.id) ?? 0)),
    }))
    .filter((c) => c.totalCents > 0)
    .sort((a, b) => b.totalCents - a.totalCents);
  return {
    receitasCents: t.receita ?? 0,
    despesasCents: Math.max(0, (t.despesa ?? 0) + parcelasCents - reembolsadoCents),
    parcelasCents,
    extraordinariasCents: Number(extra[0]?.total ?? 0),
    transferidoCents: t.transferencia ?? 0,
    aConfirmar: pend[0]?.aConfirmar ?? 0,
    semData: pend[0]?.semData ?? 0,
    reembolsadoCents,
    pagoPorTerceirosCents: Number(terceiros[0]?.total ?? 0),
    porCategoria,
  };
}
