import { cache } from "react";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { accounts, attachments, categories, reimbursements, transactions } from "@/db/schema";
import type { DB } from "@/db/types";
import { previsaoReembolso, proximaRecarga } from "@/lib/benefits";
import { daysBetween, todayISO } from "@/lib/dates";
import { audit } from "./audit";
import { DomainError, isUniqueViolation } from "./errors";
import { getSettings } from "./settings";
import { intervaloDoMes } from "./transactions";

/** Dia em que o VR é recarregado (informado pelo Gustavo: carrega dia 20/21). */
export const DIA_RECARGA_VR = 20;

async function despesaDoUsuario(db: DB, userId: string, expenseId: string) {
  const [t] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, expenseId), eq(transactions.userId, userId), isNull(transactions.deletedAt)));
  if (!t) throw new DomainError("Despesa não encontrada");
  if (t.kind !== "despesa") throw new DomainError("Só despesas podem ter reembolso");
  return t;
}

async function pedido(db: DB, userId: string, id: string) {
  const [r] = await db.select().from(reimbursements).where(and(eq(reimbursements.id, id), eq(reimbursements.userId, userId)));
  if (!r) throw new DomainError("Pedido de reembolso não encontrado");
  return r;
}

export async function createReimbursement(
  db: DB,
  userId: string,
  input: { expenseId: string; eligibleCents: number | null; sentDate: string | null; notes?: string | null },
) {
  const t = await despesaDoUsuario(db, userId, input.expenseId);
  const elegivel = input.eligibleCents ?? t.amountCents;
  if (elegivel <= 0) throw new DomainError("Informe o valor que pode ser reembolsado");
  if (elegivel > t.amountCents) throw new DomainError("O valor elegível não pode passar do valor pago");
  try {
    const [r] = await db
      .insert(reimbursements)
      .values({
        userId,
        expenseId: t.id,
        eligibleCents: elegivel,
        status: input.sentDate ? "enviado" : "a_enviar",
        sentDate: input.sentDate,
        expectedDate: input.sentDate ? previsaoReembolso(input.sentDate) : null,
        notes: input.notes ?? null,
      })
      .returning();
    await audit(db, userId, "create", "reimbursement", r!.id, { eligibleCents: elegivel });
    return r!;
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("Esta despesa já tem um pedido de reembolso");
    throw e;
  }
}

export async function markSent(db: DB, userId: string, id: string, sentDate: string) {
  const r = await pedido(db, userId, id);
  if (r.status === "recebido") throw new DomainError("Este reembolso já foi recebido");
  await db
    .update(reimbursements)
    .set({ status: "enviado", sentDate, expectedDate: previsaoReembolso(sentDate), updatedAt: new Date() })
    .where(eq(reimbursements.id, id));
  await audit(db, userId, "update", "reimbursement", id, { status: "enviado" });
}

export async function markDenied(db: DB, userId: string, id: string) {
  const r = await pedido(db, userId, id);
  if (r.status === "recebido") throw new DomainError("Desfaça o recebimento antes de marcar como negado");
  await db.update(reimbursements).set({ status: "negado", updatedAt: new Date() }).where(eq(reimbursements.id, id));
  await audit(db, userId, "update", "reimbursement", id, { status: "negado" });
}

/**
 * Registra o dinheiro que caiu na conta. Se já existe uma receita igual importada do extrato
 * (mesmo valor e conta, até 7 dias de diferença), ela vira o crédito do reembolso em vez de duplicar.
 */
export async function markReceived(
  db: DB,
  userId: string,
  id: string,
  input: { amountCents: number; date: string; accountId: string },
) {
  const r = await pedido(db, userId, id);
  if (r.status === "recebido") throw new DomainError("Este reembolso já foi registrado como recebido");
  if (input.amountCents <= 0) throw new DomainError("Informe o valor recebido");
  const [conta] = await db
    .select({ id: accounts.id, archived: accounts.archived })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId)));
  if (!conta || conta.archived) throw new DomainError("Escolha a conta onde o dinheiro caiu");
  const despesa = await despesaDoUsuario(db, userId, r.expenseId);

  return db.transaction(async (tx) => {
    const [existente] = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          isNull(transactions.reimbursesId),
          eq(transactions.kind, "receita"),
          eq(transactions.accountId, input.accountId),
          eq(transactions.amountCents, input.amountCents),
          sql`abs(${transactions.date} - ${input.date}::date) <= 7`,
        ),
      )
      .limit(1);
    let creditId: string;
    if (existente) {
      await tx
        .update(transactions)
        .set({ reimbursesId: despesa.id, categoryId: null, confirmation: "confirmado", updatedAt: new Date() })
        .where(eq(transactions.id, existente.id));
      creditId = existente.id;
    } else {
      const [c] = await tx
        .insert(transactions)
        .values({
          userId,
          kind: "receita",
          accountId: input.accountId,
          amountCents: input.amountCents,
          date: input.date,
          description: `Reembolso: ${despesa.description}`.slice(0, 120),
          reimbursesId: despesa.id,
          status: "pago",
        })
        .returning({ id: transactions.id });
      creditId = c!.id;
    }
    await tx
      .update(reimbursements)
      .set({ status: "recebido", receivedCents: input.amountCents, receivedDate: input.date, creditId, updatedAt: new Date() })
      .where(eq(reimbursements.id, id));
    await audit(tx as unknown as DB, userId, "update", "reimbursement", id, { status: "recebido", reaproveitou: !!existente });
    return { creditId, reaproveitou: !!existente };
  });
}

/** Desfaz o recebimento: o crédito criado pelo app é apagado; um importado volta a ser receita comum. */
export async function undoReceived(db: DB, userId: string, id: string) {
  const r = await pedido(db, userId, id);
  if (r.status !== "recebido") return;
  await db.transaction(async (tx) => {
    if (r.creditId) {
      const [c] = await tx.select({ importHash: transactions.importHash }).from(transactions).where(eq(transactions.id, r.creditId));
      if (c?.importHash) await tx.update(transactions).set({ reimbursesId: null, updatedAt: new Date() }).where(eq(transactions.id, r.creditId));
      else await tx.update(transactions).set({ deletedAt: new Date() }).where(eq(transactions.id, r.creditId));
    }
    await tx
      .update(reimbursements)
      .set({ status: "enviado", receivedCents: null, receivedDate: null, creditId: null, updatedAt: new Date() })
      .where(eq(reimbursements.id, id));
  });
  await audit(db, userId, "restore", "reimbursement", id);
}

export async function deleteReimbursement(db: DB, userId: string, id: string) {
  const r = await pedido(db, userId, id);
  if (r.status === "recebido") await undoReceived(db, userId, id);
  await db.delete(reimbursements).where(eq(reimbursements.id, id));
  await audit(db, userId, "archive", "reimbursement", id);
}

export const listReimbursements = cache(async function listReimbursements(db: DB, userId: string) {
  return db
    .select({
      id: reimbursements.id,
      status: reimbursements.status,
      eligibleCents: reimbursements.eligibleCents,
      sentDate: reimbursements.sentDate,
      expectedDate: reimbursements.expectedDate,
      receivedCents: reimbursements.receivedCents,
      receivedDate: reimbursements.receivedDate,
      expenseId: transactions.id,
      description: transactions.description,
      expenseCents: transactions.amountCents,
      expenseDate: transactions.date,
      anexos: sql<number>`(select count(*)::int from ${attachments} where ${attachments.transactionId} = ${transactions.id})`,
    })
    .from(reimbursements)
    .innerJoin(transactions, eq(transactions.id, reimbursements.expenseId))
    .where(and(eq(reimbursements.userId, userId), isNull(transactions.deletedAt)))
    .orderBy(sql`case ${reimbursements.status} when 'a_enviar' then 0 when 'enviado' then 1 when 'recebido' then 2 else 3 end`, desc(transactions.date));
});

export type ReembolsoRow = Awaited<ReturnType<typeof listReimbursements>>[number];

export async function getReimbursementOfExpense(db: DB, userId: string, expenseId: string) {
  const [r] = await db
    .select()
    .from(reimbursements)
    .where(and(eq(reimbursements.userId, userId), eq(reimbursements.expenseId, expenseId)));
  return r ?? null;
}

/** Despesas de saúde (categoria Saúde e subcategorias) dos últimos 120 dias ainda sem pedido de reembolso. */
export async function healthExpensesWithoutRequest(db: DB, userId: string, hoje = todayISO()) {
  const mae = alias(categories, "mae");
  const desde = new Date(Date.parse(hoje) - 120 * 864e5).toISOString().slice(0, 10);
  return db
    .select({ id: transactions.id, description: transactions.description, amountCents: transactions.amountCents, date: transactions.date })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(mae, eq(mae.id, categories.parentId))
    .leftJoin(reimbursements, eq(reimbursements.expenseId, transactions.id))
    .where(
      and(
        eq(transactions.userId, userId),
        isNull(transactions.deletedAt),
        eq(transactions.kind, "despesa"),
        gte(transactions.date, desde),
        isNull(reimbursements.id),
        sql`coalesce(${mae.name}, ${categories.name}) = 'Saúde'`,
      ),
    )
    .orderBy(desc(transactions.date))
    .limit(20);
}

/** Resumo dos benefícios: auxílio-saúde (reembolsos), VR e VT, para o mês de `hoje`. */
export async function benefitOverview(db: DB, userId: string, hoje = todayISO()) {
  const mes = hoje.slice(0, 7);
  const { inicio, fim } = intervaloDoMes(mes);
  const mae = alias(categories, "mae");
  const [settings, pedidos, contas, movBenef, complementoVT] = await Promise.all([
    getSettings(db, userId),
    listReimbursements(db, userId),
    db
      .select({ id: accounts.id, name: accounts.name, type: accounts.type })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.archived, false), inArray(accounts.type, ["vale_refeicao", "vale_transporte"]))),
    // Entradas e saídas do mês nas contas de benefício
    db
      .select({
        accountId: transactions.accountId,
        toAccountId: transactions.toAccountId,
        kind: transactions.kind,
        total: sql<string>`sum(${transactions.amountCents})`,
      })
      .from(transactions)
      .innerJoin(accounts, sql`${accounts.id} in (${transactions.accountId}, ${transactions.toAccountId})`)
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          gte(transactions.date, inicio),
          lt(transactions.date, fim),
          inArray(accounts.type, ["vale_refeicao", "vale_transporte"]),
        ),
      )
      .groupBy(transactions.accountId, transactions.toAccountId, transactions.kind),
    // Transporte pago com dinheiro próprio (fora do VT)
    db
      .select({ total: sql<string>`coalesce(sum(${transactions.amountCents}), 0)` })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .innerJoin(categories, eq(categories.id, transactions.categoryId))
      .leftJoin(mae, eq(mae.id, categories.parentId))
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          eq(transactions.kind, "despesa"),
          gte(transactions.date, inicio),
          lt(transactions.date, fim),
          ne(accounts.type, "vale_transporte"),
          // ::text: funciona mesmo antes da migração 0007 criar o valor no enum
          sql`${accounts.type}::text <> 'terceiros'`,
          sql`coalesce(${mae.name}, ${categories.name}) = 'Transporte'`,
        ),
      ),
  ]);

  const doMes = pedidos.filter((p) => p.expenseDate && p.expenseDate >= inicio && p.expenseDate < fim && p.status !== "negado");
  const usadoSaude = doMes.reduce((s, p) => s + p.eligibleCents, 0);
  const aReceber = pedidos.filter((p) => p.status === "enviado").reduce((s, p) => s + p.eligibleCents, 0);
  const aEnviar = pedidos.filter((p) => p.status === "a_enviar");

  const uso = (id: string) => {
    let entrou = 0;
    let saiu = 0;
    for (const m of movBenef) {
      const v = Number(m.total);
      if (m.kind === "receita" && m.accountId === id) entrou += v;
      else if (m.kind === "transferencia" && m.toAccountId === id) entrou += v;
      else if (m.accountId === id && m.kind !== "receita") saiu += v;
    }
    return { entrouCents: entrou, usadoCents: saiu };
  };
  const recarga = proximaRecarga(hoje, DIA_RECARGA_VR);
  return {
    mes,
    saude: {
      limiteCents: settings.healthAllowanceCents,
      usadoCents: usadoSaude,
      disponivelCents: Math.max(0, settings.healthAllowanceCents - usadoSaude),
      aReceberCents: aReceber,
      aEnviar: aEnviar.length,
      proximaPrevisao: pedidos.filter((p) => p.status === "enviado" && p.expectedDate).map((p) => p.expectedDate!).sort()[0] ?? null,
    },
    vr: contas.filter((c) => c.type === "vale_refeicao").map((c) => ({ ...c, ...uso(c.id) })),
    vt: contas.filter((c) => c.type === "vale_transporte").map((c) => ({ ...c, ...uso(c.id) })),
    vtComplementoCents: Number(complementoVT[0]?.total ?? 0),
    recargaVR: recarga,
    diasAteRecarga: Math.max(1, daysBetween(hoje, recarga)),
  };
}
