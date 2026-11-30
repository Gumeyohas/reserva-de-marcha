import { cache } from "react";
import { and, asc, eq, inArray } from "drizzle-orm";
import { accounts, categories, commitmentsTable, events, plannedItems, type Certainty } from "@/db/schema";
import type { DB } from "@/db/types";
import { audit } from "./audit";
import { DomainError } from "./errors";

async function contaDoUsuario(db: DB, userId: string, accountId: string) {
  const [a] = await db
    .select({ id: accounts.id, type: accounts.type, archived: accounts.archived })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
  if (!a || a.archived) throw new DomainError("Escolha uma conta ou cartão ativo");
  return a;
}

async function categoriaDoUsuario(db: DB, userId: string, categoryId: string | null) {
  if (!categoryId) return;
  const [c] = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  if (!c) throw new DomainError("Categoria não encontrada");
}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

// ---------------------------------------------------------------- compromissos recorrentes

export interface CommitmentInput {
  description: string;
  kind: "despesa" | "receita";
  amountCents: number;
  accountId: string;
  categoryId: string | null;
  dayOfMonth: number;
  businessDay: boolean;
  startMonth: string;
  endMonth: string | null;
}

function validarCompromisso(i: CommitmentInput) {
  if (!i.description.trim()) throw new DomainError("Descreva o compromisso");
  if (!(i.amountCents > 0)) throw new DomainError("Informe um valor maior que zero");
  if (!(i.dayOfMonth >= 1 && i.dayOfMonth <= 31)) throw new DomainError("Dia inválido");
  if (!MES.test(i.startMonth)) throw new DomainError("Mês de início inválido");
  if (i.endMonth && (!MES.test(i.endMonth) || i.endMonth < i.startMonth)) throw new DomainError("Mês final inválido");
}

export async function createCommitment(db: DB, userId: string, i: CommitmentInput) {
  validarCompromisso(i);
  await contaDoUsuario(db, userId, i.accountId);
  await categoriaDoUsuario(db, userId, i.categoryId);
  const [c] = await db
    .insert(commitmentsTable)
    .values({ userId, ...i, description: i.description.trim() })
    .returning();
  await audit(db, userId, "create", "commitment", c!.id, { amountCents: i.amountCents });
  return c!;
}

/** Encerrar: a partir do mês informado não acontece mais (cancelar uma assinatura remove só as cobranças futuras). */
export async function endCommitment(db: DB, userId: string, id: string, lastMonth: string | null) {
  const [c] = await db.select().from(commitmentsTable).where(and(eq(commitmentsTable.id, id), eq(commitmentsTable.userId, userId)));
  if (!c) throw new DomainError("Compromisso não encontrado");
  if (lastMonth && (!MES.test(lastMonth) || lastMonth < c.startMonth)) throw new DomainError("Mês final inválido");
  await db.update(commitmentsTable).set({ endMonth: lastMonth, active: lastMonth === null ? false : c.active, updatedAt: new Date() }).where(eq(commitmentsTable.id, id));
  await audit(db, userId, "update", "commitment", id, { endMonth: lastMonth });
}

export async function deleteCommitment(db: DB, userId: string, id: string) {
  const r = await db.delete(commitmentsTable).where(and(eq(commitmentsTable.id, id), eq(commitmentsTable.userId, userId))).returning({ id: commitmentsTable.id });
  if (!r.length) throw new DomainError("Compromisso não encontrado");
  await audit(db, userId, "archive", "commitment", id);
}

export const listCommitments = cache(async function listCommitments(db: DB, userId: string) {
  return db
    .select({
      id: commitmentsTable.id,
      description: commitmentsTable.description,
      kind: commitmentsTable.kind,
      amountCents: commitmentsTable.amountCents,
      accountId: commitmentsTable.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      categoryId: commitmentsTable.categoryId,
      categoryName: categories.name,
      dayOfMonth: commitmentsTable.dayOfMonth,
      businessDay: commitmentsTable.businessDay,
      startMonth: commitmentsTable.startMonth,
      endMonth: commitmentsTable.endMonth,
      active: commitmentsTable.active,
    })
    .from(commitmentsTable)
    .innerJoin(accounts, eq(accounts.id, commitmentsTable.accountId))
    .leftJoin(categories, eq(categories.id, commitmentsTable.categoryId))
    .where(eq(commitmentsTable.userId, userId))
    .orderBy(asc(commitmentsTable.dayOfMonth), asc(commitmentsTable.description));
});
export type CommitmentRow = Awaited<ReturnType<typeof listCommitments>>[number];

// ---------------------------------------------------------------- previstos e eventos

export interface PlannedInput {
  description: string;
  kind: "despesa" | "receita";
  amountCents: number | null;
  date: string;
  accountId: string | null;
  installments: number;
  certainty: Certainty;
  eventId: string | null;
  paidBy: string | null;
  toReserve: boolean;
  categoryId: string | null;
}

export async function createPlanned(db: DB, userId: string, i: PlannedInput) {
  if (!i.description.trim()) throw new DomainError("Descreva o item");
  if (i.amountCents !== null && !(i.amountCents > 0)) throw new DomainError("Valor inválido (deixe vazio se ainda não sabe)");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) throw new DomainError("Informe a data");
  if (!(i.installments >= 1 && i.installments <= 48)) throw new DomainError("Parcelas: de 1 a 48");
  if (i.toReserve && i.kind !== "receita") throw new DomainError("Só uma entrada pode ir para a reserva");
  if (i.accountId) await contaDoUsuario(db, userId, i.accountId);
  await categoriaDoUsuario(db, userId, i.categoryId);
  if (i.eventId) {
    const [e] = await db.select({ id: events.id }).from(events).where(and(eq(events.id, i.eventId), eq(events.userId, userId)));
    if (!e) throw new DomainError("Evento não encontrado");
  }
  const [p] = await db
    .insert(plannedItems)
    .values({ userId, ...i, description: i.description.trim(), paidBy: i.paidBy?.trim() || null })
    .returning();
  await audit(db, userId, "create", "planned_item", p!.id, { amountCents: i.amountCents });
  return p!;
}

export async function setPlannedStatus(db: DB, userId: string, id: string, status: "previsto" | "confirmado" | "realizado" | "cancelado") {
  const r = await db
    .update(plannedItems)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(plannedItems.id, id), eq(plannedItems.userId, userId)))
    .returning({ id: plannedItems.id });
  if (!r.length) throw new DomainError("Item não encontrado");
  await audit(db, userId, "update", "planned_item", id, { status });
}

export async function setPlannedAmount(db: DB, userId: string, id: string, amountCents: number | null) {
  if (amountCents !== null && !(amountCents > 0)) throw new DomainError("Valor inválido");
  const r = await db
    .update(plannedItems)
    .set({ amountCents, updatedAt: new Date() })
    .where(and(eq(plannedItems.id, id), eq(plannedItems.userId, userId)))
    .returning({ id: plannedItems.id });
  if (!r.length) throw new DomainError("Item não encontrado");
  await audit(db, userId, "update", "planned_item", id, { amountCents });
}

export async function deletePlanned(db: DB, userId: string, id: string) {
  const r = await db.delete(plannedItems).where(and(eq(plannedItems.id, id), eq(plannedItems.userId, userId))).returning({ id: plannedItems.id });
  if (!r.length) throw new DomainError("Item não encontrado");
  await audit(db, userId, "archive", "planned_item", id);
}

export const listPlanned = cache(async function listPlanned(db: DB, userId: string) {
  return db
    .select({
      id: plannedItems.id,
      description: plannedItems.description,
      kind: plannedItems.kind,
      amountCents: plannedItems.amountCents,
      date: plannedItems.date,
      accountId: plannedItems.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      installments: plannedItems.installments,
      certainty: plannedItems.certainty,
      status: plannedItems.status,
      eventId: plannedItems.eventId,
      paidBy: plannedItems.paidBy,
      toReserve: plannedItems.toReserve,
      categoryId: plannedItems.categoryId,
    })
    .from(plannedItems)
    .leftJoin(accounts, eq(accounts.id, plannedItems.accountId))
    .where(eq(plannedItems.userId, userId))
    .orderBy(asc(plannedItems.date), asc(plannedItems.description));
});
export type PlannedRow = Awaited<ReturnType<typeof listPlanned>>[number];

export async function createEvent(db: DB, userId: string, i: { name: string; startDate: string; endDate: string | null; budgetCents: number | null; notes: string | null }) {
  if (!i.name.trim()) throw new DomainError("Dê um nome ao evento");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.startDate)) throw new DomainError("Informe a data de início");
  if (i.endDate && i.endDate < i.startDate) throw new DomainError("A data final é antes do início");
  if (i.budgetCents !== null && i.budgetCents < 0) throw new DomainError("Orçamento inválido");
  const [e] = await db.insert(events).values({ userId, ...i, name: i.name.trim() }).returning();
  await audit(db, userId, "create", "event", e!.id, { budgetCents: i.budgetCents });
  return e!;
}

export async function deleteEvent(db: DB, userId: string, id: string) {
  const r = await db.delete(events).where(and(eq(events.id, id), eq(events.userId, userId))).returning({ id: events.id });
  if (!r.length) throw new DomainError("Evento não encontrado");
  await audit(db, userId, "archive", "event", id);
}

/** Eventos com seus itens e totais: previsto, confirmado, pago (por você) e o que outras pessoas pagam. */
export async function listEvents(db: DB, userId: string) {
  const [evs, itens] = await Promise.all([
    db.select().from(events).where(and(eq(events.userId, userId), eq(events.archived, false))).orderBy(asc(events.startDate)),
    listPlanned(db, userId),
  ]);
  return evs.map((e) => {
    const meus = itens.filter((x) => x.eventId === e.id);
    const ativos = meus.filter((x) => x.status !== "cancelado");
    const meusGastos = ativos.filter((x) => !x.paidBy && x.kind === "despesa");
    const soma = (l: typeof meus) => l.reduce((s, x) => s + (x.amountCents ?? 0), 0);
    return {
      ...e,
      itens: meus,
      previstoCents: soma(meusGastos),
      confirmadoCents: soma(meusGastos.filter((x) => x.status === "confirmado" || x.status === "realizado")),
      pagoCents: soma(meusGastos.filter((x) => x.status === "realizado")),
      outrosCents: soma(ativos.filter((x) => !!x.paidBy)),
      desconhecidos: meusGastos.filter((x) => x.amountCents === null).length,
    };
  });
}

export async function plannedByIds(db: DB, userId: string, ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(plannedItems).where(and(eq(plannedItems.userId, userId), inArray(plannedItems.id, ids)));
}
