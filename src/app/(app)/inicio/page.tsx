import type { Metadata } from "next";
import Link from "next/link";
import { Mascote } from "@/components/Mascote";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { daysBetween, formatFullDate, formatShortDate, greeting, nextPayday, payCycle, todayISO } from "@/lib/dates";
import { getBalanceSummary, listAccounts } from "@/server/accounts";
import { faturaAberta, getStatement, listCards } from "@/server/cards";
import { monthSummary } from "@/server/transactions";
import { getClima } from "@/server/weather";
import { sair } from "../../entrar/actions";

export const metadata: Metadata = { title: "Início" };

export default async function InicioPage({ searchParams }: { searchParams: Promise<{ senha?: string }> }) {
  const { senha } = await searchParams;
  const user = await requireUser();
  const [resumo, contas, clima, mes] = await Promise.all([
    getBalanceSummary(db, user.id),
    listAccounts(db, user.id),
    getClima(),
    monthSummary(db, user.id, todayISO().slice(0, 7)),
  ]);
  const cartoes = await listCards(db, user.id);
  const faturas = await Promise.all(cartoes.map((c) => getStatement(db, user.id, c.id, faturaAberta(c)).then((f) => ({ c, f }))));
  const maiorCategoria = Math.max(1, ...mes.porCategoria.map((c) => c.totalCents));
  const hoje = todayISO();
  const salario = nextPayday(hoje);
  const faltam = daysBetween(hoje, salario);
  const ciclo = payCycle(hoje);
  const total = Math.max(1, daysBetween(ciclo.start, ciclo.end));
  const cicloPct = Math.min(100, Math.max(0, Math.round((daysBetween(ciclo.start, hoje) / total) * 100)));
  const dataCompleta = formatFullDate(hoje);
  const semContas = contas.length === 0;

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">
            {greeting()}
            {user.name ? `, ${user.name}` : ""}
          </p>
          <h1 className="text-[22px] font-extrabold leading-tight tracking-tight first-letter:uppercase">{dataCompleta}</h1>
        </div>
        {!user.name && (
          <Link href="/ajustes" className="shrink-0 text-sm font-bold text-accent">
            Definir nome
          </Link>
        )}
        <form action={sair} className="shrink-0">
          <button
            aria-label="Sair do app"
            title="Sair"
            className="flex h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-bold text-muted hover:text-ink"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            Sair
          </button>
        </form>
      </header>

      {senha === "ok" && (
        <p role="status" className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-strong">
          Senha alterada. Use a nova senha no próximo acesso.
        </p>
      )}

      <section aria-label="Dinheiro livre" className="rise flex flex-col gap-3 overflow-hidden rounded-3xl bg-hero p-5 text-hero-text">
        <div className="flex items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-hero-muted">Dinheiro livre em conta</span>
            <span className="text-4xl font-extrabold tracking-tight">{formatBRL(resumo.livreCents)}</span>
            <span className="text-sm font-semibold text-mint">Benefícios e cartões ficam fora deste valor</span>
          </div>
          <div className="-mb-1 -mr-2 shrink-0">
            <Mascote estado="trabalhando" tamanho={124} clima={clima} />
          </div>
        </div>
        {clima && (
          <p className="flex flex-wrap items-center gap-x-2 border-t border-white/10 pt-3 text-xs text-hero-muted">
            <span className="font-bold text-hero-text">
              {clima.temperatura}° · {clima.descricao}
            </span>
            {clima.minima !== null && clima.maxima !== null && (
              <span>
                mín {clima.minima}° · máx {clima.maxima}°
              </span>
            )}
            <span className="ml-auto">{clima.local}</span>
          </p>
        )}
      </section>

      <section aria-label="Próximo salário" className="rise flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 [animation-delay:60ms]">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[15px] font-bold">Próximo salário</span>
          <span className="text-sm text-muted">
            <strong className="text-ink">{formatShortDate(salario, true)}</strong>
            {faltam === 0 ? " · é hoje" : ` · faltam ${faltam} ${faltam === 1 ? "dia" : "dias"}`}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label="Quanto do ciclo salarial já passou"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={cicloPct}
        >
          <div className="bar-in h-full rounded-full bg-accent" style={{ width: `${cicloPct}%` }} />
        </div>
        <span className="text-xs text-muted">
          Ciclo de {formatShortDate(ciclo.start)} a {formatShortDate(ciclo.end)} · 1º dia útil do mês, já com feriados
        </span>
      </section>

      {semContas ? (
        <Link href="/contas" className="rise rounded-2xl border border-dashed border-line bg-surface p-4 text-sm">
          <span className="block font-bold">Comece cadastrando suas contas</span>
          <span className="text-muted">Bradesco, Nubank, XP e Pluxee já estão na lista de instituições.</span>
        </Link>
      ) : (
        <section aria-label="Benefícios e cartões" className="rise grid grid-cols-3 gap-2 [animation-delay:80ms]">
          {[
            { label: "VR", value: resumo.beneficiosCents.vale_refeicao },
            { label: "VT", value: resumo.beneficiosCents.vale_transporte },
            { label: "Cartões", value: resumo.cartaoDevedorCents, debt: true },
          ].map((c) => (
            <div key={c.label} className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-3">
              <span className="text-[11px] font-bold text-muted">{c.label}</span>
              <span className={`text-[15px] font-extrabold ${c.debt && (c.value ?? 0) > 0 ? "text-warn-text" : ""}`}>
                {c.value === undefined ? "—" : formatBRL(c.value)}
              </span>
            </div>
          ))}
        </section>
      )}

      {faturas.map(({ c, f }) => (
        <Link key={c.id} href={`/cartoes/${c.id}`} className="rise flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 [animation-delay:120ms]">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 text-muted">
            <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
            <path d="M2.5 10h19M6 15h4" />
          </svg>
          <span className="flex min-w-0 grow flex-col">
            <span className="truncate text-sm font-bold">Fatura {c.name}</span>
            <span className="text-xs text-muted">
              fecha {formatShortDate(f.fechamento)} · vence {formatShortDate(f.vencimento)}
            </span>
          </span>
          <span className="shrink-0 text-[15px] font-extrabold">{formatBRL(f.totalCents)}</span>
        </Link>
      ))}

      <section aria-label="Este mês" className="rise flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 [animation-delay:160ms]">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-bold">Este mês</h2>
          <Link href="/movimentacoes" className="text-sm font-bold text-accent">
            Ver movimentações
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col">
            <span className="text-xs text-muted">Entradas</span>
            <span className="text-lg font-extrabold text-accent">{formatBRL(mes.receitasCents)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-xs text-muted">Despesas</span>
            <span className="text-lg font-extrabold">{formatBRL(mes.despesasCents)}</span>
          </div>
        </div>
        {mes.porCategoria.length > 0 ? (
          <ul aria-label="Para onde foi o dinheiro" className="flex flex-col gap-2 border-t border-line pt-3">
            {mes.porCategoria.slice(0, 4).map((c) => (
              <li key={c.id ?? "sem"} className="flex flex-col gap-1">
                <div className="flex justify-between text-[13px]">
                  <span>{c.nome}</span>
                  <span className="font-bold">{formatBRL(c.totalCents)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div className="bar-in h-full rounded-full" style={{ width: `${Math.round((c.totalCents / maiorCategoria) * 100)}%`, background: c.cor }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Link href="/movimentacoes/nova" className="rounded-xl border border-dashed border-line p-3 text-sm text-muted">
            Nenhuma despesa registrada neste mês. <span className="font-bold text-accent">Registrar a primeira</span>
          </Link>
        )}
        <p className="text-xs text-muted">Transferências entre suas contas, como pagar a fatura, não entram em despesas.</p>
      </section>

      {mes.aConfirmar > 0 && (
        <Link href="/movimentacoes?filtro=a-confirmar" className="rise flex items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-warn-text [animation-delay:200ms]">
          <span className="text-sm font-bold">{mes.aConfirmar} {mes.aConfirmar === 1 ? "lançamento" : "lançamentos"} a confirmar</span>
          <span className="ml-auto text-sm font-bold">Conferir</span>
        </Link>
      )}
    </>
  );
}
