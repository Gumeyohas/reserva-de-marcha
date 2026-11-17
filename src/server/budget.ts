import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { accounts, budgets, categories, transactions } from "@/db/schema";
import type { DB } from "@/db/types";
import { accountGroup } from "@/lib/accounts";
import { percentual, poupancaPossivel, projecao, situacao, type Situacao } from "@/lib/budget";
import { todayISO } from "@/lib/dates";
import { audit } from "./audit";
import { getBalanceSummary } from "./accounts";
import { faturaAberta, getStatement, listCards } from "./cards";
import { DomainError } from "./errors";
import { getSettings } from "./settings";
import { intervaloDoMes, monthSummary } from "./transactions";

export async function setBudget(db: DB, userId: string, categoryId: string, limitCents: number | null) {
  const [cat] = await db
    .select({ id: categories.id, parentId: categories.parentId, kind: categories.kind })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  if (!cat) throw new DomainError("Categoria não encontrada");
  if (cat.parentId) throw new DomainError("O limite vale para a categoria principal");
  if (cat.kind !== "despesa") throw new DomainError("Só categorias de despesa têm limite");
  if (limitCents === null || limitCents === 0) {
    await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.categoryId, categoryId)));
  } else {
    if (limitCents < 0) throw new DomainError("Limite inválido");
    await db
      .insert(budgets)
      .values({ userId, categoryId, limitCents })
      .onConflictDoUpdate({ target: [budgets.userId, budgets.categoryId], set: { limitCents, updatedAt: new Date() } });
  }
  await audit(db, userId, "update", "budget", categoryId, { limitCents });
}

export interface LinhaOrcamento {
  categoryId: string;
  nome: string;
  cor: string;
  limiteCents: number | null;
  usadoCents: number;
  disponivelCents: number | null;
  percentual: number | null;
  projecaoCents: number;
  situacao: Situacao;
}

/**
 * Orçamento do mês: limite, usado (despesas líquidas de reembolso), disponível, %, projeção.
 * Mais o saldo projetado para o fim do mês, considerando o que ainda vai sair.
 */
export async function budgetOverview(db: DB, userId: string, mes: string, hoje = todayISO()) {
  const { inicio, fim } = intervaloDoMes(mes);
  const [cats, limites, resumo, settings] = await Promise.all([
    db
      .select({ id: categories.id, name: categories.name, color: categories.color })
      .from(categories)
      .where(and(eq(categories.userId, userId), isNull(categories.parentId), eq(categories.kind, "despesa"), eq(categories.archived, false)))
      .orderBy(asc(categories.sortOrder)),
    db.select({ categoryId: budgets.categoryId, limitCents: budgets.limitCents }).from(budgets).where(eq(budgets.userId, userId)),
    monthSummary(db, userId, mes),
    getSettings(db, userId),
  ]);
  const limitePor = new Map(limites.map((l) => [l.categoryId, l.limitCents]));
  const usadoPor = new Map(resumo.porCategoria.map((c) => [c.id, c.totalCents]));

  const linhas: LinhaOrcamento[] = cats.map((c) => {
    const limite = limitePor.get(c.id) ?? null;
    const usado = usadoPor.get(c.id) ?? 0;
    return {
      categoryId: c.id,
      nome: c.name,
      cor: c.color,
      limiteCents: limite,
      usadoCents: usado,
      disponivelCents: limite === null ? null : limite - usado,
      percentual: percentual(usado, limite),
      projecaoCents: projecao(usado, mes, hoje),
      situacao: situacao(usado, limite),
    };
  });
  const comLimite = linhas.filter((l) => l.limiteCents !== null);
  const planejado = comLimite.reduce((s, l) => s + l.limiteCents!, 0);
  const usadoNoPlanejado = comLimite.reduce((s, l) => s + l.usadoCents, 0);
  const semCategoria = resumo.porCategoria.find((c) => c.id === null)?.totalCents ?? 0;

  const atual = mes === hoje.slice(0, 7);
  const futuro = atual ? await projetarSaldo(db, userId, hoje, fim) : null;

  return {
    mes,
    atual,
    linhas: [...comLimite.sort((a, b) => (b.percentual ?? 0) - (a.percentual ?? 0)), ...linhas.filter((l) => l.limiteCents === null)],
    planejadoCents: planejado,
    usadoNoPlanejadoCents: usadoNoPlanejado,
    despesasCents: resumo.despesasCents,
    semCategoriaCents: semCategoria,
    receitasCents: resumo.receitasCents,
    projecaoDespesasCents: projecao(resumo.despesasCents, mes, hoje),
    alertas: comLimite.filter((l) => l.situacao === "perto" || l.situacao === "passou"),
    metaPoupancaCents: settings.savingsGoalCents,
    rendaCents: settings.netIncomeCents,
    futuro: futuro && {
      ...futuro,
      poupancaPossivelCents: poupancaPossivel(settings.savingsGoalCents, futuro.saldoProjetadoCents),
    },
    inicio,
  };
}

/**
 * Saldo projetado para o fim do mês = dinheiro livre hoje
 *  + receitas pendentes até o fim do mês − despesas pendentes até o fim do mês (fora do cartão)
 *  − faturas de cartão que vencem até o fim do mês.
 */
async function projetarSaldo(db: DB, userId: string, hoje: string, fim: string) {
  const [saldos, pend, cards] = await Promise.all([
    getBalanceSummary(db, userId),
    db
      .select({ kind: transactions.kind, type: accounts.type, total: sql<string>`sum(${transactions.amountCents})` })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          eq(transactions.status, "pendente"),
          gte(transactions.date, hoje),
          lt(transactions.date, fim),
        ),
      )
      .groupBy(transactions.kind, accounts.type),
    listCards(db, userId),
  ]);
  let receitas = 0;
  let despesas = 0;
  for (const p of pend) {
    if (accountGroup(p.type) !== "livre") continue;
    if (p.kind === "receita") receitas += Number(p.total);
    if (p.kind === "despesa") despesas += Number(p.total);
  }
  // Faturas que vencem de hoje até o fim do mês (a fatura aberta ou a fechada que ainda não venceu)
  const faturas: { nome: string; vencimento: string; totalCents: number }[] = [];
  for (const c of cards) {
    const aberta = faturaAberta(c, hoje);
    const [y, m] = aberta.split("-").map(Number) as [number, number];
    const anterior = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    for (const mesFatura of [anterior, aberta]) {
      const f = await getStatement(db, userId, c.id, mesFatura, hoje);
      const restante = f.totalCents - f.pagoCents;
      if (f.vencimento >= hoje && f.vencimento < fim && restante > 0) faturas.push({ nome: c.name, vencimento: f.vencimento, totalCents: restante });
    }
  }
  const faturasCents = faturas.reduce((s, f) => s + f.totalCents, 0);
  return {
    livreHojeCents: saldos.livreCents,
    receitasPendentesCents: receitas,
    despesasPendentesCents: despesas,
    faturas,
    faturasCents,
    saldoProjetadoCents: saldos.livreCents + receitas - despesas - faturasCents,
  };
}


/** Limites cadastrados (consulta leve, para o Início). */
export async function listBudgets(db: DB, userId: string) {
  return db.select({ categoryId: budgets.categoryId, limitCents: budgets.limitCents }).from(budgets).where(eq(budgets.userId, userId));
}
