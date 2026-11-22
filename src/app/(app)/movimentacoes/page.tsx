import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatShortDate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import {
  listTransactions,
  monthSummary,
  type TransactionRow,
} from "@/server/transactions";
import { LinhaLancamento } from "./LinhaLancamento";

export const metadata: Metadata = { title: "Movimentações" };

function deslocarMes(mes: string, delta: number): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function nomeMes(mes: string): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

type Filtro = "tudo" | "despesa" | "receita" | "transferencia" | "a-confirmar";
const FILTROS: { v: Filtro; l: string }[] = [
  { v: "tudo", l: "Tudo" },
  { v: "despesa", l: "Despesas" },
  { v: "receita", l: "Receitas" },
  { v: "transferencia", l: "Transferências" },
  { v: "a-confirmar", l: "A confirmar" },
];

export default async function MovimentacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; filtro?: string; q?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const hoje = todayISO();
  const semData = sp.mes === "sem-data";
  const mes = semData
    ? hoje.slice(0, 7)
    : /^\d{4}-\d{2}$/.test(sp.mes ?? "")
      ? sp.mes!
      : hoje.slice(0, 7);
  const filtro: Filtro = FILTROS.some((f) => f.v === sp.filtro)
    ? (sp.filtro as Filtro)
    : "tudo";
  const busca = (sp.q ?? "").slice(0, 60);

  const [lista, resumo] = await Promise.all([
    listTransactions(db, user.id, {
      mes: semData ? "sem-data" : busca ? undefined : mes,
      kind:
        filtro === "despesa" ||
        filtro === "receita" ||
        filtro === "transferencia"
          ? filtro
          : undefined,
      aConfirmar: filtro === "a-confirmar",
      busca,
    }),
    monthSummary(db, user.id, mes),
  ]);

  const grupos = new Map<string, TransactionRow[]>();
  for (const t of lista) {
    const k = t.date ?? "sem-data";
    grupos.set(k, [...(grupos.get(k) ?? []), t]);
  }
  const url = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const all = {
      mes: semData ? "sem-data" : mes,
      filtro: filtro === "tudo" ? undefined : filtro,
      q: busca || undefined,
      ...p,
    };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    return `/movimentacoes?${q}`;
  };

  const seta = (d: "M15 18l-6-6 6-6" | "M9 18l6-6-6-6") => (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d={d} />
    </svg>
  );
  const maiorCat = Math.max(1, ...resumo.porCategoria.map((c) => c.totalCents));

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">
          Movimentações
        </h1>
        <div className="flex gap-2">
          <Link href="/importar" className="btn" aria-label="Importar extrato">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
            </svg>
            <span className="hidden sm:inline">Importar extrato</span>
          </Link>
          <Link href="/movimentacoes/nova" className="btn btn-primary">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>
              Novo<span className="hidden sm:inline"> lançamento</span>
            </span>
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Mês"
          className="card flex w-full items-center justify-between gap-1 rounded-2xl p-1 sm:w-auto"
        >
          <Link
            href={url({ mes: deslocarMes(mes, -1) })}
            aria-label="Mês anterior"
            className="btn btn-ghost btn-icon"
          >
            {seta("M15 18l-6-6 6-6")}
          </Link>
          <span className="min-w-40 text-center text-[15px] font-extrabold first-letter:uppercase">
            {semData ? "Sem data" : busca ? `Busca: “${busca}”` : nomeMes(mes)}
          </span>
          <Link
            href={url({ mes: deslocarMes(mes, 1) })}
            aria-label="Próximo mês"
            className="btn btn-ghost btn-icon"
          >
            {seta("M9 18l6-6-6-6")}
          </Link>
        </nav>
        {!semData && !busca && (
          <section
            aria-label="Resumo do mês"
            className="card grid w-full grid-cols-3 divide-x divide-line rounded-2xl sm:w-auto"
          >
            <div className="flex flex-col px-4 py-2">
              <span className="hint">Entradas</span>
              <span className="font-extrabold text-accent">
                {formatBRL(resumo.receitasCents)}
              </span>
            </div>
            <div className="flex flex-col px-4 py-2">
              <span className="hint">Despesas</span>
              <span className="font-extrabold">
                {formatBRL(resumo.despesasCents)}
              </span>
            </div>
            <div className="flex flex-col px-4 py-2">
              <span className="hint">Transferido</span>
              <span className="font-extrabold text-muted">
                {formatBRL(resumo.transferidoCents)}
              </span>
            </div>
          </section>
        )}
      </div>

      {!semData && !busca && resumo.pagoPorTerceirosCents > 0 && (
        <p className="hint -mt-1">
          Fora das despesas: {formatBRL(resumo.pagoPorTerceirosCents)} gastos em contas de outras pessoas.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filtrar lançamentos"
          className="flex flex-wrap gap-2"
        >
          {FILTROS.map((f) => (
            <Link
              key={f.v}
              href={url({ filtro: f.v === "tudo" ? undefined : f.v })}
              aria-current={filtro === f.v && !semData ? "true" : undefined}
              className="chip"
            >
              {f.l}
              {f.v === "a-confirmar" && resumo.aConfirmar > 0 && (
                <span className="rounded-full bg-warn-soft px-1.5 text-xs text-warn-text">
                  {resumo.aConfirmar}
                </span>
              )}
            </Link>
          ))}
          <Link
            href={url({ mes: semData ? undefined : "sem-data" })}
            aria-current={semData ? "true" : undefined}
            className="chip"
          >
            Sem data
            {resumo.semData > 0 && (
              <span className="rounded-full bg-surface-2 px-1.5 text-xs text-muted">
                {resumo.semData}
              </span>
            )}
          </Link>
        </div>
        <form
          role="search"
          action="/movimentacoes"
          className="relative w-full sm:max-w-sm"
        >
          <label htmlFor="busca" className="sr-only">
            Buscar lançamento
          </label>
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="absolute left-3 top-3.5 text-muted"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            id="busca"
            name="q"
            type="search"
            defaultValue={busca}
            placeholder="Buscar em todos os meses"
            className="input pl-10"
          />
          {filtro !== "tudo" && (
            <input type="hidden" name="filtro" value={filtro} />
          )}
        </form>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        {lista.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 border-dashed px-4 py-10 text-center">
            <span className="text-[15px] font-bold">
              Nenhum lançamento aqui
            </span>
            <span className="text-sm text-muted">
              Troque o filtro ou o mês, ou registre um lançamento em Novo.
            </span>
          </div>
        ) : (
          <section aria-label="Lançamentos" className="card overflow-hidden">
            <div className="hidden grid-cols-[2.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-x-4 px-4 py-2.5 text-xs font-bold text-muted lg:grid">
              <span />
              <span>Descrição</span>
              <span>Categoria</span>
              <span>Conta</span>
              <span className="text-right">Valor</span>
            </div>
            {[...grupos.entries()].map(([data, itens]) => (
              <div key={data}>
                <h2 className="flex justify-between border-t border-line bg-ground/60 px-4 py-2 text-xs font-extrabold text-muted first-letter:uppercase">
                  <span>
                    {data === "sem-data"
                      ? "Sem data — a confirmar"
                      : data === hoje
                        ? `Hoje, ${formatShortDate(data, true)}`
                        : formatShortDate(data, true)}
                  </span>
                  <span>{itens.length}</span>
                </h2>
                <ul className="divide-y divide-line">
                  {itens.map((t) => (
                    <LinhaLancamento key={t.id} t={t} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}
        {!semData && !busca && resumo.porCategoria.length > 0 && (
          <aside
            aria-label="Despesas por categoria"
            className="card hidden flex-col gap-3 p-5 xl:flex"
          >
            <h2 className="font-extrabold">Para onde foi o dinheiro</h2>
            <ul className="flex flex-col gap-3">
              {resumo.porCategoria.slice(0, 8).map((c) => (
                <li key={c.id ?? "sem"} className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-sm"
                        style={{ background: c.cor }}
                      />
                      {c.nome}
                    </span>
                    <strong>{formatBRL(c.totalCents)}</strong>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="bar-in h-full rounded-full"
                      style={{
                        width: `${Math.round((c.totalCents / maiorCat) * 100)}%`,
                        background: c.cor,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <Link href="/orcamento" className="text-sm font-bold text-accent">
              Ver orçamento
            </Link>
          </aside>
        )}
      </div>
      {lista.length === 500 && (
        <p className="text-center text-xs text-muted">
          Mostrando os 500 mais recentes. Use a busca ou os filtros.
        </p>
      )}
    </>
  );
}
