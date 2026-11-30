import { cache } from "react";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { accounts, assetSales, installmentPlans, reserveBuckets, reserveMoves, transactions } from "@/db/schema";
import type { DB } from "@/db/types";
import { accountGroup } from "@/lib/accounts";

import { audit } from "./audit";
import { DomainError, isUniqueViolation } from "./errors";

export async function createBucket(db: DB, userId: string, i: { name: string; kind: "emergencia" | "planejada"; targetCents: number | null }) {
  if (!i.name.trim()) throw new DomainError("Dê um nome à reserva");
  if (i.targetCents !== null && i.targetCents <= 0) throw new DomainError("Meta inválida");
  try {
    const [b] = await db.insert(reserveBuckets).values({ userId, ...i, name: i.name.trim() }).returning();
    await audit(db, userId, "create", "reserve_bucket", b!.id);
    return b!;
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("Já existe uma reserva com esse nome");
    throw e;
  }
}

async function bucketDoUsuario(db: DB, userId: string, bucketId: string) {
  const [b] = await db.select().from(reserveBuckets).where(and(eq(reserveBuckets.id, bucketId), eq(reserveBuckets.userId, userId)));
  if (!b) throw new DomainError("Reserva não encontrada");
  return b;
}

/**
 * Guardar (valor positivo) ou usar (negativo) a reserva. A reserva é uma marcação do dinheiro que já está
 * nas contas livres: guardar não cria dinheiro; usar exige motivo e não pode deixar a reserva negativa.
 */
export async function moveReserve(db: DB, userId: string, i: { bucketId: string; date: string; amountCents: number; reason: string }) {
  const b = await bucketDoUsuario(db, userId, i.bucketId);
  if (!i.amountCents) throw new DomainError("Informe o valor");
  if (!i.reason.trim()) throw new DomainError("Diga o motivo");
  if (i.amountCents < 0) {
    const saldo = (await bucketBalances(db, userId)).find((x) => x.id === b.id)?.saldoCents ?? 0;
    if (saldo + i.amountCents < 0) throw new DomainError("A reserva não tem esse valor");
  }
  const [m] = await db.insert(reserveMoves).values({ userId, ...i, reason: i.reason.trim() }).returning();
  await audit(db, userId, i.amountCents > 0 ? "create" : "update", "reserve_move", m!.id, { amountCents: i.amountCents });
  return m!;
}

export const bucketBalances = cache(async function bucketBalances(db: DB, userId: string) {
  const rows = await db
    .select({
      id: reserveBuckets.id,
      name: reserveBuckets.name,
      kind: reserveBuckets.kind,
      targetCents: reserveBuckets.targetCents,
      saldoCents: sql<string>`coalesce(sum(${reserveMoves.amountCents}), 0)`,
    })
    .from(reserveBuckets)
    .leftJoin(reserveMoves, eq(reserveMoves.bucketId, reserveBuckets.id))
    .where(and(eq(reserveBuckets.userId, userId), eq(reserveBuckets.archived, false)))
    .groupBy(reserveBuckets.id)
    .orderBy(asc(reserveBuckets.createdAt));
  return rows.map((r) => ({ ...r, saldoCents: Number(r.saldoCents) }));
});

export async function reserveTotal(db: DB, userId: string) {
  return (await bucketBalances(db, userId)).reduce((s, b) => s + b.saldoCents, 0);
}

export async function reserveHistory(db: DB, userId: string, limit = 30) {
  return db
    .select({ id: reserveMoves.id, date: reserveMoves.date, amountCents: reserveMoves.amountCents, reason: reserveMoves.reason, bucket: reserveBuckets.name })
    .from(reserveMoves)
    .innerJoin(reserveBuckets, eq(reserveBuckets.id, reserveMoves.bucketId))
    .where(eq(reserveMoves.userId, userId))
    .orderBy(desc(reserveMoves.date), desc(reserveMoves.createdAt))
    .limit(limit);
}

// ---------------------------------------------------------------- venda de bens

export async function createSale(
  db: DB,
  userId: string,
  i: { description: string; originalCents: number | null; saleCents: number; expectedDate: string | null; planId: string | null; bucketId: string | null },
) {
  if (!i.description.trim()) throw new DomainError("Descreva o bem vendido");
  if (!(i.saleCents > 0)) throw new DomainError("Informe o valor da venda");
  if (i.planId) {
    const [p] = await db.select({ id: installmentPlans.id }).from(installmentPlans).where(and(eq(installmentPlans.id, i.planId), eq(installmentPlans.userId, userId)));
    if (!p) throw new DomainError("Parcelamento não encontrado");
  }
  if (i.bucketId) await bucketDoUsuario(db, userId, i.bucketId);
  const [s] = await db.insert(assetSales).values({ userId, ...i, description: i.description.trim() }).returning();
  await audit(db, userId, "create", "asset_sale", s!.id, { saleCents: i.saleCents });
  return s!;
}

/**
 * Venda recebida: entra na conta como receita EXTRAORDINÁRIA (não conta como renda do mês) e, se houver
 * reserva escolhida, é guardada nela. As parcelas da compra original continuam.
 */
export async function receiveSale(db: DB, userId: string, saleId: string, i: { accountId: string; date: string; amountCents?: number }) {
  const [s] = await db.select().from(assetSales).where(and(eq(assetSales.id, saleId), eq(assetSales.userId, userId)));
  if (!s) throw new DomainError("Venda não encontrada");
  if (s.status !== "a_receber") throw new DomainError("Esta venda não está a receber");
  const [conta] = await db.select({ id: accounts.id, type: accounts.type }).from(accounts).where(and(eq(accounts.id, i.accountId), eq(accounts.userId, userId)));
  if (!conta || accountGroup(conta.type) !== "livre") throw new DomainError("Escolha a conta onde o dinheiro caiu");
  const valor = i.amountCents ?? s.saleCents;
  return db.transaction(async (tx) => {
    const [c] = await tx
      .insert(transactions)
      .values({ userId, kind: "receita", accountId: conta.id, amountCents: valor, date: i.date, description: `Venda: ${s.description}`.slice(0, 120), status: "pago", extraordinary: true })
      .returning({ id: transactions.id });
    if (s.bucketId) await tx.insert(reserveMoves).values({ userId, bucketId: s.bucketId, date: i.date, amountCents: valor, reason: `Venda: ${s.description}` });
    await tx.update(assetSales).set({ status: "recebida", receivedDate: i.date, creditId: c!.id, saleCents: valor, updatedAt: new Date() }).where(eq(assetSales.id, s.id));
    await audit(tx as unknown as DB, userId, "update", "asset_sale", s.id, { status: "recebida" });
  });
}

export async function cancelSale(db: DB, userId: string, saleId: string) {
  const r = await db
    .update(assetSales)
    .set({ status: "cancelada", updatedAt: new Date() })
    .where(and(eq(assetSales.id, saleId), eq(assetSales.userId, userId), eq(assetSales.status, "a_receber")))
    .returning({ id: assetSales.id });
  if (!r.length) throw new DomainError("Só uma venda a receber pode ser cancelada");
  await audit(db, userId, "update", "asset_sale", saleId, { status: "cancelada" });
}

export async function listSales(db: DB, userId: string) {
  return db
    .select({
      id: assetSales.id,
      description: assetSales.description,
      originalCents: assetSales.originalCents,
      saleCents: assetSales.saleCents,
      expectedDate: assetSales.expectedDate,
      receivedDate: assetSales.receivedDate,
      status: assetSales.status,
      planId: assetSales.planId,
      bucketId: assetSales.bucketId,
    })
    .from(assetSales)
    .where(eq(assetSales.userId, userId))
    .orderBy(desc(assetSales.createdAt));
}

