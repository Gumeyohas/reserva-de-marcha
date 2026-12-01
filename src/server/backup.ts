import { eq } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import type { DB } from "@/db/types";

/** Tabelas do usuário, na ordem em que podem ser restauradas (cada uma só depende das anteriores). */
const TABELAS = {
  user_settings: s.userSettings,
  institutions: s.institutions,
  categories: s.categories,
  accounts: s.accounts,
  import_batches: s.importBatches,
  transactions: s.transactions,
  installment_plans: s.installmentPlans,
  merchant_rules: s.merchantRules,
  attachments: s.attachments,
  reimbursements: s.reimbursements,
  budgets: s.budgets,
  commitments: s.commitmentsTable,
  events: s.events,
  planned_items: s.plannedItems,
  reserve_buckets: s.reserveBuckets,
  reserve_moves: s.reserveMoves,
  asset_sales: s.assetSales,
  audit_log: s.auditLog,
} as const;

export type NomeTabela = keyof typeof TABELAS;
export const VERSAO_BACKUP = 1;

export interface Backup {
  app: "reserva-de-marcha";
  versaoBackup: number;
  versaoApp: string;
  exportadoEm: string;
  tabelas: Record<NomeTabela, Record<string, unknown>[]>;
}

/** Cópia completa dos dados do usuário (sem os arquivos de comprovante, que ficam no Storage). */
export async function exportarDados(db: DB, userId: string, versaoApp: string): Promise<Backup> {
  const tabelas = {} as Backup["tabelas"];
  for (const [nome, t] of Object.entries(TABELAS) as [NomeTabela, PgTable & { userId: typeof s.accounts.userId }][]) {
    tabelas[nome] = (await db.select().from(t).where(eq(t.userId, userId))) as Record<string, unknown>[];
    // A chave do Atalho não vai para o backup: depois de restaurar, gere outra em Ajustes
    if (nome === "user_settings") for (const r of tabelas[nome]) { r.captureTokenHash = null; r.captureTokenHint = null; }
  }
  return { app: "reserva-de-marcha", versaoBackup: VERSAO_BACKUP, versaoApp, exportadoEm: new Date().toISOString(), tabelas };
}

// Carimbos de data e hora voltam como texto ISO no JSON; datas simples (AAAA-MM-DD) ficam como texto
const CARIMBO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * Restaura um backup num banco VAZIO para esse usuário (recuperação de desastre).
 * Recusa se já houver contas, para nunca misturar ou duplicar dados.
 */
export async function restaurarBackup(db: DB, userId: string, b: Backup) {
  if (b.app !== "reserva-de-marcha" || b.versaoBackup !== VERSAO_BACKUP) throw new Error("Arquivo de backup não reconhecido");
  const [jaTem] = await db.select({ id: s.accounts.id }).from(s.accounts).where(eq(s.accounts.userId, userId)).limit(1);
  if (jaTem) throw new Error("Este usuário já tem dados; a restauração só roda num banco vazio");
  await db.transaction(async (tx) => {
    // As categorias e instituições padrão criadas no primeiro acesso dão lugar às do backup
    await tx.delete(s.categories).where(eq(s.categories.userId, userId));
    await tx.delete(s.institutions).where(eq(s.institutions.userId, userId));
    for (const [nome, t] of Object.entries(TABELAS) as [NomeTabela, PgTable][]) {
      const linhas = (b.tabelas[nome] ?? []).map((r) => {
        const o: Record<string, unknown> = { ...r, userId };
        for (const k of Object.keys(o)) if (typeof o[k] === "string" && CARIMBO.test(o[k] as string)) o[k] = new Date(o[k] as string);
        return o;
      });
      if (nome === "categories") {
        // Mães antes das filhas
        linhas.sort((a, c) => Number(!!a.parentId) - Number(!!c.parentId));
      }
      if (nome === "transactions") {
        // Créditos de reembolso apontam para outras despesas: grava sem o vínculo e liga depois
        const vinculos = linhas.filter((l) => l.reimbursesId).map((l) => [l.id, l.reimbursesId] as const);
        for (const l of linhas) l.reimbursesId = null;
        for (let i = 0; i < linhas.length; i += 200) await tx.insert(t).values(linhas.slice(i, i + 200) as never);
        for (const [id, ref] of vinculos) await tx.update(s.transactions).set({ reimbursesId: ref as string }).where(eq(s.transactions.id, id as string));
        continue;
      }
      if (nome === "user_settings") await tx.delete(s.userSettings).where(eq(s.userSettings.userId, userId));
      for (let i = 0; i < linhas.length; i += 200) await tx.insert(t).values(linhas.slice(i, i + 200) as never);
    }
  });
}

/** CSV dos lançamentos para abrir em planilha (ponto e vírgula, valores em reais com vírgula). */
export async function lancamentosCsv(db: DB, userId: string): Promise<string> {
  const contas = new Map((await db.select({ id: s.accounts.id, name: s.accounts.name }).from(s.accounts).where(eq(s.accounts.userId, userId))).map((c) => [c.id, c.name]));
  const cats = new Map((await db.select({ id: s.categories.id, name: s.categories.name }).from(s.categories).where(eq(s.categories.userId, userId))).map((c) => [c.id, c.name]));
  const rows = await db
    .select()
    .from(s.transactions)
    .where(eq(s.transactions.userId, userId))
    .orderBy(s.transactions.date);
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const linhas = ["data;tipo;descricao;valor;conta;conta_destino;categoria;status;excluido"];
  for (const r of rows) {
    linhas.push(
      [
        r.date ?? "",
        r.kind,
        esc(r.description),
        (r.amountCents / 100).toFixed(2).replace(".", ","),
        esc(contas.get(r.accountId) ?? ""),
        esc(r.toAccountId ? (contas.get(r.toAccountId) ?? "") : ""),
        esc(r.categoryId ? (cats.get(r.categoryId) ?? "") : ""),
        r.status,
        r.deletedAt ? "sim" : "",
      ].join(";"),
    );
  }
  return "﻿" + linhas.join("\n") + "\n";
}

