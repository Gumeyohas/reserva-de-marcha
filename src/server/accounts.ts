import { cache } from "react";
import { and, asc, eq } from "drizzle-orm";
import { accounts, institutions } from "@/db/schema";
import type { DB } from "@/db/types";
import { summarizeBalances } from "@/lib/accounts";
import { todayISO } from "@/lib/dates";
import type { AccountInput, AccountUpdateInput } from "@/lib/validation";
import { audit } from "./audit";
import { balanceDeltas } from "./transactions";
import { DomainError, isUniqueViolation } from "./errors";

export const listAccounts = cache(async function listAccounts(db: DB, userId: string, opts: { includeArchived?: boolean } = {}) {
  const where = opts.includeArchived
    ? eq(accounts.userId, userId)
    : and(eq(accounts.userId, userId), eq(accounts.archived, false));
  const [rows, deltas] = await Promise.all([
    db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      archived: accounts.archived,
      openingBalanceCents: accounts.openingBalanceCents,
      openingDate: accounts.openingDate,
      walletName: accounts.walletName,
      creditLimitCents: accounts.creditLimitCents,
      closingDay: accounts.closingDay,
      dueDay: accounts.dueDay,
      institutionId: accounts.institutionId,
      institutionName: institutions.name,
    })
    .from(accounts)
    .innerJoin(institutions, eq(institutions.id, accounts.institutionId))
    .where(where)
    .orderBy(asc(institutions.name), asc(accounts.name)),
    balanceDeltas(db, userId),
  ]);
  // Saldo atual = saldo inicial + lançamentos pagos (receitas, despesas e transferências)
  return rows.map((r) => ({ ...r, balanceCents: r.openingBalanceCents + (deltas.get(r.id) ?? 0) }));
});

export type AccountRow = Awaited<ReturnType<typeof listAccounts>>[number];

/** Saldo atual da conta: saldo inicial + lançamentos pagos. */
export function currentBalance(a: Pick<AccountRow, "balanceCents">): number {
  return a.balanceCents;
}

export async function getBalanceSummary(db: DB, userId: string) {
  const rows = await listAccounts(db, userId);
  return summarizeBalances(rows.map((r) => ({ type: r.type, balanceCents: currentBalance(r), archived: r.archived })));
}

export async function createAccount(db: DB, userId: string, input: AccountInput) {
  // A instituição precisa ser do próprio usuário
  const inst = await db
    .select({ id: institutions.id })
    .from(institutions)
    .where(and(eq(institutions.id, input.institutionId), eq(institutions.userId, userId)));
  if (inst.length === 0) throw new DomainError("Instituição não encontrada");

  try {
    const [row] = await db
      .insert(accounts)
      .values({
        userId,
        institutionId: input.institutionId,
        name: input.name,
        type: input.type,
        // Cartão: o valor digitado é quanto se deve; guardamos como saldo negativo (dívida)
        openingBalanceCents: input.type === "cartao_credito" ? -Math.abs(input.openingBalance) : input.openingBalance,
        openingDate: input.openingDate,
        creditLimitCents: input.creditLimit,
        closingDay: input.closingDay,
        dueDay: input.dueDay,
      })
      .returning();
    await audit(db, userId, "create", "account", row!.id, { name: input.name, type: input.type });
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("Já existe uma conta com esse nome");
    throw err;
  }
}

export async function setAccountArchived(db: DB, userId: string, accountId: string, archived: boolean) {
  const rows = await db
    .update(accounts)
    .set({ archived, updatedAt: new Date() })
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .returning({ id: accounts.id });
  if (rows.length === 0) throw new DomainError("Conta não encontrada");
  await audit(db, userId, archived ? "archive" : "restore", "account", accountId);
}

/**
 * Edita a conta. Se `balance` vier preenchido, ele é o saldo que o banco mostra hoje:
 * o saldo inicial é recalculado para que saldo inicial + lançamentos = esse valor.
 */
export async function updateAccount(db: DB, userId: string, input: AccountUpdateInput) {
  const [atual] = await db
    .select({ id: accounts.id, type: accounts.type, openingBalanceCents: accounts.openingBalanceCents, openingDate: accounts.openingDate })
    .from(accounts)
    .where(and(eq(accounts.id, input.id), eq(accounts.userId, userId)));
  if (!atual) throw new DomainError("Conta não encontrada");
  const cartao = atual.type === "cartao_credito";
  if (cartao && (!input.closingDay || !input.dueDay)) throw new DomainError("Cartão precisa do dia de fechamento e de vencimento");

  let opening = atual.openingBalanceCents;
  let openingDate = atual.openingDate;
  if (input.balance !== null) {
    const deltas = await balanceDeltas(db, userId);
    const alvo = cartao ? -Math.abs(input.balance) : input.balance;
    opening = alvo - (deltas.get(atual.id) ?? 0);
    openingDate = todayISO();
  }
  try {
    await db
      .update(accounts)
      .set({
        name: input.name,
        openingBalanceCents: opening,
        openingDate,
        creditLimitCents: cartao ? input.creditLimit : null,
        closingDay: cartao ? input.closingDay : null,
        dueDay: cartao ? input.dueDay : null,
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, atual.id));
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("Já existe uma conta com esse nome");
    throw err;
  }
  await audit(db, userId, "update", "account", atual.id, {
    name: input.name,
    saldoInicialAntes: atual.openingBalanceCents,
    saldoInicialDepois: opening,
  });
}
