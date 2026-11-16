import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatShortDate, todayISO } from "@/lib/dates";
import { PAYMENT_LABEL } from "@/lib/ledger";
import { formatBRL } from "@/lib/money";
import { listTransactions, monthSummary, type TransactionRow } from "@/server/transactions";

export const metadata: Metadata = { title: "Movimentações" };

function deslocarMes(mes: string, delta: number): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function nomeMes(mes: string): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

type Filtro = "tudo" | "despesa" | "receita" | "transferencia" | "a-confirmar";
const FILTROS: { v: Filtro; l: string }[] = [
  { v: "tudo", l: "Tudo" },
  { v: "despesa", l: "Despesas" },
  { v: "receita", l: "Receitas" },
  { v: "transferencia", l: "Transferências" },
  { v: "a-confirmar", l: "A confirmar" },
];

function sinal(t: TransactionRow) {
  if (t.kind === "receita") return { texto: `+ ${formatBRL(t.amountCents)}`, cor: "text-accent" };
  if (t.kind === "despesa") return { texto: `− ${formatBRL(t.amountCents)}`, cor: "" };
  return { texto: formatBRL(t.amountCents), cor: "text-muted" };
}

function Item({ t }: { t: TransactionRow }) {
  const s = sinal(t);
  const iniciais = t.description
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const detalhe =
    t.kind === "transferencia"
      ? `${t.accountName} → ${t.toAccountName} · não conta como gasto`
      : [t.categoryName ?? "Sem categoria", t.accountName, t.paymentMethod ? PAYMENT_LABEL[t.paymentMethod] : null].filter(Boolean).join(" · ");
  const aConfirmar = t.confirmation === "a_confirmar";
  return (
    <li>
      <Link href={`/movimentacoes/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[13px] font-extrabold ${aConfirmar ? "bg-warn-soft text-warn-text" : "bg-surface-2"}`}
          style={!aConfirmar && t.categoryColor ? { boxShadow: `inset 0 -3px 0 ${t.categoryColor}` } : undefined}
        >
          {t.kind === "transferencia" ? "⇄" : iniciais || "?"}
        </span>
        <span className="flex min-w-0 grow flex-col">
          <span className="truncate text-[15px] font-bold">{t.description}</span>
          <span className={`truncate text-xs ${aConfirmar ? "font-semibold text-warn-text" : "text-muted"}`}>
            {aConfirmar ? `A confirmar · ${detalhe}` : detalhe}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className={`text-[15px] font-bold ${s.cor}`}>{s.texto}</span>
          <span className="flex gap-1 text-[11px] text-muted">
            {t.status === "pendente" && <span>pendente</span>}
            {t.recurring && <span>recorrente</span>}
            {t.anexos > 0 && (
              <span className="flex items-center gap-0.5" aria-label={`${t.anexos} comprovante(s)`}>
                <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
                </svg>
                {t.anexos}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

export default async function MovimentacoesPage({ searchParams }: { searchParams: Promise<{ mes?: string; filtro?: string; q?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const hoje = todayISO();
  const semData = sp.mes === "sem-data";
  const mes = semData ? hoje.slice(0, 7) : /^\d{4}-\d{2}$/.test(sp.mes ?? "") ? sp.mes! : hoje.slice(0, 7);
  const filtro: Filtro = FILTROS.some((f) => f.v === sp.filtro) ? (sp.filtro as Filtro) : "tudo";
  const busca = (sp.q ?? "").slice(0, 60);

  const [lista, resumo] = await Promise.all([
    listTransactions(db, user.id, {
      mes: semData ? "sem-data" : busca ? undefined : mes,
      kind: filtro === "despesa" || filtro === "receita" || filtro === "transferencia" ? filtro : undefined,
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
    const all = { mes: semData ? "sem-data" : mes, filtro: filtro === "tudo" ? undefined : filtro, q: busca || undefined, ...p };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    return `/movimentacoes?${q}`;
  };

  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight">Movimentações</h1>
        <div className="flex gap-2">
        <Link href="/importar" className="flex h-11 items-center gap-1 rounded-xl border border-line bg-surface px-3 text-sm font-bold">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
          </svg>
          Importar
        </Link>
        <Link href="/movimentacoes/nova" className="flex h-11 items-center gap-1 rounded-xl bg-accent px-4 text-sm font-bold text-white dark:text-ink">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Novo
        </Link>
        </div>
      </header>

      <nav aria-label="Mês" className="flex items-center justify-between rounded-2xl border border-line bg-surface p-1">
        <Link href={url({ mes: deslocarMes(mes, -1) })} aria-label="Mês anterior" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-surface-2">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </Link>
        <span className="text-[15px] font-bold first-letter:uppercase">{semData ? "Sem data" : busca ? `Busca: “${busca}”` : nomeMes(mes)}</span>
        <Link href={url({ mes: deslocarMes(mes, 1) })} aria-label="Próximo mês" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-surface-2">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 18l6-6-6-6" /></svg>
        </Link>
      </nav>

      {!semData && !busca && (
        <section aria-label="Resumo do mês" className="grid grid-cols-3 gap-2">
          <div className="flex flex-col gap-0.5 rounded-2xl border border-line bg-surface p-3">
            <span className="text-[11px] font-bold text-muted">Entradas</span>
            <span className="text-sm font-extrabold text-accent">{formatBRL(resumo.receitasCents)}</span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-2xl border border-line bg-surface p-3">
            <span className="text-[11px] font-bold text-muted">Despesas</span>
            <span className="text-sm font-extrabold">{formatBRL(resumo.despesasCents)}</span>
          </div>
          <div className="flex flex-col gap-0.5 rounded-2xl border border-line bg-surface p-3">
            <span className="text-[11px] font-bold text-muted">Transferido</span>
            <span className="text-sm font-extrabold text-muted">{formatBRL(resumo.transferidoCents)}</span>
          </div>
        </section>
      )}

      <form role="search" action="/movimentacoes" className="flex gap-2">
        <label htmlFor="busca" className="sr-only">
          Buscar lançamento
        </label>
        <input id="busca" name="q" type="search" defaultValue={busca} placeholder="Buscar em todos os meses" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]" />
        {filtro !== "tudo" && <input type="hidden" name="filtro" value={filtro} />}
      </form>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {FILTROS.map((f) => (
          <Link
            key={f.v}
            href={url({ filtro: f.v === "tudo" ? undefined : f.v })}
            aria-current={filtro === f.v ? "true" : undefined}
            className={`flex min-h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold ${filtro === f.v ? "bg-ink text-ground" : "border border-line bg-surface"}`}
          >
            {f.l}
            {f.v === "a-confirmar" && resumo.aConfirmar > 0 && <span className="ml-1.5 rounded-full bg-warn-soft px-1.5 text-xs text-warn-text">{resumo.aConfirmar}</span>}
          </Link>
        ))}
        <Link
          href={url({ mes: semData ? undefined : "sem-data" })}
          aria-current={semData ? "true" : undefined}
          className={`flex min-h-10 shrink-0 items-center rounded-full px-4 text-sm font-bold ${semData ? "bg-ink text-ground" : "border border-line bg-surface"}`}
        >
          Sem data{resumo.semData > 0 ? ` · ${resumo.semData}` : ""}
        </Link>
      </div>

      {lista.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-surface px-4 py-8 text-center">
          <span className="text-[15px] font-bold">Nenhum lançamento aqui</span>
          <span className="text-sm text-muted">Toque em Novo para registrar uma despesa, receita ou transferência.</span>
        </div>
      ) : (
        [...grupos.entries()].map(([data, itens]) => (
          <section key={data} aria-label={data} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <h2 className="flex justify-between px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted">
              <span>{data === "sem-data" ? "Sem data · a confirmar" : data === hoje ? `Hoje · ${formatShortDate(data, true)}` : formatShortDate(data, true)}</span>
              <span>{itens.length}</span>
            </h2>
            <ul className="divide-y divide-line">
              {itens.map((t) => (
                <Item key={t.id} t={t} />
              ))}
            </ul>
          </section>
        ))
      )}
      {lista.length === 500 && <p className="text-center text-xs text-muted">Mostrando os 500 mais recentes. Use a busca ou os filtros.</p>}
    </>
  );
}
