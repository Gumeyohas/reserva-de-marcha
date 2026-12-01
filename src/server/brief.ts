import { and, eq, sql } from "drizzle-orm";
import type { DB } from "@/db/types";
import { dailyBriefs, transactions, userSettings } from "@/db/schema";
import { mesDeVencimento } from "@/lib/card";
import { daysBetween, formatShortDate } from "@/lib/dates";
import { deslocarMes, nomeMes } from "@/lib/mes";
import { formatBRL } from "@/lib/money";
import { cronogramaDe, listCards, listPlans } from "./cards";
import { projetar } from "./projection";

/** Um item do resumo do dia. */
export interface ItemResumo {
  tipo: "verba" | "vencimento" | "alerta" | "ontem" | "conferir" | "categoria" | "parcelas";
  texto: string;
  tom: "info" | "alerta" | "bom";
  href: string;
}

export interface Resumo {
  data: string;
  titulo: string;
  itens: ItemResumo[];
}

type Projecao = Awaited<ReturnType<typeof projetar>>;

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
function quando(hoje: string, data: string) {
  const d = daysBetween(hoje, data);
  if (d === 0) return "hoje";
  if (d === 1) return "amanhã";
  return `${DIAS[new Date(`${data}T12:00:00Z`).getUTCDay()]} (${formatShortDate(data)})`;
}

/** Diferença percentual arredondada: 1,45 → "45%". */
const pct = (r: number) => `${Math.round((r - 1) * 100)}%`;

/**
 * Gasto por categoria principal no mês até hoje, comparado com a média dos 3 meses anteriores
 * proporcional ao dia do mês. Ignora compras parceladas (contam pela parcela, na fatura) e contas de terceiros.
 */
export async function categoriasAcimaDoNormal(db: DB, userId: string, hoje: string) {
  const mes = hoje.slice(0, 7);
  const inicio = `${deslocarMes(mes, -3)}-01`;
  const r = await db.execute<{ categoria: string; nome: string; mes: string; total: string }>(sql`
    select coalesce(c.parent_id, c.id)::text as categoria, coalesce(m.name, c.name) as nome, to_char(t.date, 'YYYY-MM') as mes, sum(t.amount_cents)::text as total
    from transactions t
    join categories c on c.id = t.category_id
    left join categories m on m.id = c.parent_id
    join accounts a on a.id = t.account_id
    where t.user_id = ${userId} and t.kind = 'despesa' and t.deleted_at is null and t.status = 'pago'
      and a.type::text <> 'terceiros'
      and t.date >= ${inicio} and t.date <= ${hoje}
      and not exists (select 1 from installment_plans p where p.transaction_id = t.id)
    group by 1, 2, 3`);
  const linhas = (Array.isArray(r) ? r : (r as { rows: typeof r }).rows) as unknown as { categoria: string; nome: string; mes: string; total: string }[];
  const dia = Number(hoje.slice(8, 10));
  const [y, m] = mes.split("-").map(Number);
  const diasNoMes = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const porCat = new Map<string, { nome: string; atual: number; anteriores: number[] }>();
  for (const l of linhas) {
    const e = porCat.get(l.categoria) ?? { nome: l.nome, atual: 0, anteriores: [] };
    if (l.mes === mes) e.atual += Number(l.total);
    else e.anteriores.push(Number(l.total));
    porCat.set(l.categoria, e);
  }
  const fora: { nome: string; atualCents: number; esperadoCents: number; razao: number }[] = [];
  for (const e of porCat.values()) {
    if (e.anteriores.length === 0) continue; // sem histórico, sem comparação
    const media = e.anteriores.reduce((s, v) => s + v, 0) / 3;
    const esperado = Math.round((media * dia) / diasNoMes);
    if (esperado <= 0) continue;
    const razao = e.atual / esperado;
    if (razao >= 1.3 && e.atual - esperado >= 10000) fora.push({ nome: e.nome, atualCents: e.atual, esperadoCents: esperado, razao });
  }
  return fora.sort((a, b) => b.atualCents - b.esperadoCents - (a.atualCents - a.esperadoCents));
}

/** Monta o resumo do dia a partir da projeção e dos lançamentos. Só leitura. */
export async function gerarResumo(db: DB, userId: string, hoje: string, projecao?: Projecao): Promise<Resumo> {
  const p = projecao ?? (await projetar(db, userId, { hoje, meses: 12 }));
  const itens: ItemResumo[] = [];

  // 1. Quanto ainda pode gastar
  const cartoes = await listCards(db, userId);
  const cartaoVerba = cartoes.find((c) => c.id === p.verba.cartaoId);
  if (p.verba.fixoCents) {
    const ate = p.verba.fechaEm ? ` até ${formatShortDate(p.verba.fechaEm)}` : "";
    itens.push(
      p.verba.restanteCents > 0
        ? { tipo: "verba", texto: `Pode gastar ${formatBRL(p.verba.restanteCents)} no ${cartaoVerba?.name ?? "cartão"}${ate}`, tom: "bom", href: "/planejamento" }
        : { tipo: "verba", texto: `A verba do ${cartaoVerba?.name ?? "cartão"} acabou${p.verba.restanteCents < 0 ? `: ${formatBRL(-p.verba.restanteCents)} acima` : ""}${ate}`, tom: "alerta", href: "/planejamento" },
    );
  } else {
    itens.push({
      tipo: "verba",
      texto: `Livre de verdade: ${formatBRL(p.disponivelHojeCents)}${p.reservaHojeCents ? ` (fora a reserva de ${formatBRL(p.reservaHojeCents)})` : ""}`,
      tom: p.disponivelHojeCents < 0 ? "alerta" : "info",
      href: "/planejamento",
    });
  }

  // 2. O que vence nos próximos 3 dias
  const janela = (d: string) => d >= hoje && daysBetween(hoje, d) <= 3;
  for (const m of p.meses.slice(0, 2)) {
    for (const f of m.faturas) {
      if (janela(f.vencimento) && f.valorCents > 0) {
        itens.push({ tipo: "vencimento", texto: `Fatura do ${f.cartao} vence ${quando(hoje, f.vencimento)}: ${formatBRL(f.valorCents)}`, tom: "info", href: `/cartoes/${f.cartaoId}` });
      }
    }
    for (const s of m.saidas) {
      if (s.tipo !== "fatura" && janela(s.data) && s.valorCents > 0) {
        itens.push({ tipo: "vencimento", texto: `${s.rotulo} (${formatBRL(s.valorCents)}) sai ${quando(hoje, s.data)}`, tom: "info", href: "/planejamento" });
      }
    }
  }

  // 3. Alertas de caixa e reserva nos próximos 45 dias
  if (p.faltaCaixa && daysBetween(hoje, p.faltaCaixa.data) <= 45) {
    itens.push({ tipo: "alerta", texto: `Falta de caixa em ${formatShortDate(p.faltaCaixa.data)}: saldo previsto de ${formatBRL(p.faltaCaixa.valorCents)}`, tom: "alerta", href: "/planejamento" });
  } else if (p.tocaReserva && daysBetween(hoje, p.tocaReserva.data) <= 45) {
    itens.push({
      tipo: "alerta",
      texto: `Em ${formatShortDate(p.tocaReserva.data)} o saldo encosta na reserva (${formatBRL(p.tocaReserva.valorCents)} em conta)`,
      tom: "alerta",
      href: "/planejamento",
    });
  }

  // 4. Gastos de ontem e lançamentos a conferir
  const ontem = new Date(`${hoje}T12:00:00Z`);
  ontem.setUTCDate(ontem.getUTCDate() - 1);
  const ontemISO = ontem.toISOString().slice(0, 10);
  const [g] = await db
    .select({ total: sql<string>`coalesce(sum(${transactions.amountCents}), 0)::text`, n: sql<number>`count(*)::int` })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.kind, "despesa"),
        eq(transactions.date, ontemISO),
        sql`${transactions.deletedAt} is null`,
        sql`not exists (select 1 from installment_plans p where p.transaction_id = ${transactions.id})`,
      ),
    );
  if (g && g.n > 0) itens.push({ tipo: "ontem", texto: `Ontem: ${formatBRL(Number(g.total))} em ${g.n} ${g.n === 1 ? "compra" : "compras"}`, tom: "info", href: "/movimentacoes" });
  const [conf] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.confirmation, "a_confirmar"), sql`${transactions.deletedAt} is null`));
  if (conf && conf.n > 0) {
    itens.push({ tipo: "conferir", texto: `${conf.n} ${conf.n === 1 ? "lançamento" : "lançamentos"} para conferir (categoria ou valor)`, tom: "info", href: "/movimentacoes?filtro=a-confirmar" });
  }

  // 5. Categoria gastando acima do normal (a maior diferença)
  const fora = await categoriasAcimaDoNormal(db, userId, hoje);
  if (fora[0]) {
    const f = fora[0];
    itens.push({ tipo: "categoria", texto: `${f.nome}: ${formatBRL(f.atualCents)} no mês, ${pct(f.razao)} acima do normal para esta altura`, tom: "alerta", href: "/orcamento" });
  }

  // 6. Parcelamentos que terminam na fatura que vence neste mês
  const mesAtual = hoje.slice(0, 7);
  const planos = await listPlans(db, userId);
  const terminam = planos.filter((pl) => {
    const card = cartoes.find((c) => c.id === pl.accountId);
    const cron = cronogramaDe(pl);
    const ultima = cron[cron.length - 1];
    return card && ultima && mesDeVencimento(ultima.fatura, card.closingDay, card.dueDay) === mesAtual;
  });
  if (terminam.length) {
    const alivio = terminam.reduce((s, pl) => {
      const cron = cronogramaDe(pl);
      return s + (cron[cron.length - 1]?.valorCents ?? 0);
    }, 0);
    itens.push({
      tipo: "parcelas",
      texto: `${terminam.length === 1 ? `A última parcela de ${terminam[0]!.description} vence` : `${terminam.length} parcelamentos terminam`} em ${nomeMes(mesAtual)}: ${formatBRL(alivio)} a menos por mês depois`,
      tom: "bom",
      href: "/cartoes",
    });
  }

  return { data: hoje, titulo: itens[0]!.texto, itens: itens.slice(0, 7) };
}

/** Grava (ou atualiza) o resumo do dia. */
export async function salvarResumo(db: DB, userId: string, r: Resumo) {
  const [row] = await db
    .insert(dailyBriefs)
    .values({ userId, date: r.data, title: r.titulo, items: r.itens })
    .onConflictDoUpdate({ target: [dailyBriefs.userId, dailyBriefs.date], set: { title: r.titulo, items: r.itens, updatedAt: new Date() } })
    .returning();
  return row!;
}

export async function resumoDoDia(db: DB, userId: string, hoje: string) {
  const [r] = await db
    .select()
    .from(dailyBriefs)
    .where(and(eq(dailyBriefs.userId, userId), eq(dailyBriefs.date, hoje)));
  return r ? { data: r.date, titulo: r.title, itens: r.items as ItemResumo[], enviados: r.sentCount } : null;
}

export async function usuariosComResumo(db: DB) {
  return (await db.select({ userId: userSettings.userId }).from(userSettings).where(eq(userSettings.dailyBrief, true))).map((r) => r.userId);
}
