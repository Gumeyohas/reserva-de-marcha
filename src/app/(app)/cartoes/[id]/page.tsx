import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { somarMeses } from "@/lib/card";
import { formatShortDate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { faturaAberta, getStatement, listCards, listSubscriptions } from "@/server/cards";
import { nomeFaturaDoCartao, SITUACAO } from "../ui";

export const metadata: Metadata = { title: "Fatura" };

const Seta = ({ d }: { d: string }) => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default async function FaturaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fatura?: string }> }) {
  const user = await requireUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const card = (await listCards(db, user.id)).find((c) => c.id === id);
  if (!card) notFound();

  const hoje = todayISO();
  const aberta = faturaAberta(card, hoje);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.fatura ?? "") ? sp.fatura! : aberta;
  const [f, assinaturas] = await Promise.all([getStatement(db, user.id, id, mes, hoje), listSubscriptions(db, user.id, id)]);
  const falta = Math.max(0, f.totalCents - f.pagoCents);
  const s = SITUACAO[f.situacao];

  return (
    <>
      <header className="flex items-center gap-2">
        <Link href="/cartoes" aria-label="Voltar para cartões" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl">
          <Seta d="M15 18l-6-6 6-6" />
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight">{card.name}</h1>
      </header>

      <nav aria-label="Fatura" className="flex items-center justify-between rounded-2xl border border-line bg-surface p-1">
        <Link href={`/cartoes/${id}?fatura=${somarMeses(mes, -1)}`} aria-label="Fatura anterior" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-surface-2">
          <Seta d="M15 18l-6-6 6-6" />
        </Link>
        <span className="text-[15px] font-bold first-letter:uppercase">
          Fatura de {nomeFaturaDoCartao(card, mes)}
          {mes === aberta && <span className="ml-1 text-xs font-semibold text-accent">· atual</span>}
        </span>
        <Link href={`/cartoes/${id}?fatura=${somarMeses(mes, 1)}`} aria-label="Próxima fatura" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-surface-2">
          <Seta d="M9 18l6-6-6-6" />
        </Link>
      </nav>

      <section aria-label="Resumo da fatura" className="rise flex flex-col gap-3 rounded-3xl bg-hero p-5 text-hero-text">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-hero-muted">Total da fatura</span>
            <span className="text-3xl font-extrabold tracking-tight">{formatBRL(f.totalCents)}</span>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${s.hero}`}>{s.label}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-xs text-hero-muted">
          <span className="flex flex-col">
            Fecha<strong className="text-sm text-hero-text">{formatShortDate(f.fechamento, true)}</strong>
          </span>
          <span className="flex flex-col">
            Vence<strong className="text-sm text-hero-text">{formatShortDate(f.vencimento, true)}</strong>
          </span>
          <span className="flex flex-col">
            Pago<strong className="text-sm text-hero-text">{formatBRL(f.pagoCents)}</strong>
          </span>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Link
          href={`/movimentacoes/nova?tipo=transferencia&para=${id}${falta ? `&valor=${(falta / 100).toFixed(2).replace(".", ",")}` : ""}&desc=${encodeURIComponent(`Pagamento fatura ${card.name} $Fatura de {nomeFaturaDoCartao(card, mes)}`)}`}
          className="flex min-h-12 items-center justify-center rounded-xl bg-accent px-3 text-center text-sm font-bold text-white dark:text-ink"
        >
          Registrar pagamento
        </Link>
        <Link href={`/cartoes/${id}/parcelada`} className="flex min-h-12 items-center justify-center rounded-xl border border-line bg-surface px-3 text-center text-sm font-bold">
          Compra parcelada
        </Link>
      </div>
      <p className="-mt-1 text-xs text-muted">
        Pagar a fatura é uma transferência da conta para o cartão: não conta como gasto de novo. Compras no dia do fechamento ({card.closingDay}) ou depois vão para a fatura seguinte.
      </p>

      <section aria-label="Lançamentos da fatura" className="overflow-hidden rounded-2xl border border-line bg-surface">
        <h2 className="flex justify-between px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted">
          <span>Lançamentos</span>
          <span>{f.itens.length}</span>
        </h2>
        {f.itens.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted">Nada nesta fatura ainda.</p>
        ) : (
          <ul className="divide-y divide-line">
            {f.itens.map((i) => (
              <li key={i.id}>
                <Link href={`/movimentacoes/${i.transactionId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2/60">
                  <span className="flex min-w-0 grow flex-col">
                    <span className="truncate text-[15px] font-bold">{i.descricao}</span>
                    <span className="truncate text-xs text-muted">
                      {[i.data ? formatShortDate(i.data) : "sem data", i.categoria ?? "Sem categoria", i.tipo === "estorno" ? "estorno" : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className={`text-[15px] font-bold ${i.valorCents < 0 ? "text-accent" : ""}`}>{formatBRL(i.valorCents)}</span>
                    {i.parcela && <span className="rounded-full bg-surface-2 px-2 text-[11px] font-bold text-muted">{i.parcela}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {assinaturas.length > 0 && (
        <section aria-label="Assinaturas e recorrentes" className="overflow-hidden rounded-2xl border border-line bg-surface">
          <h2 className="px-4 pb-1 pt-3 text-[15px] font-bold">Assinaturas e recorrentes</h2>
          <ul className="divide-y divide-line">
            {assinaturas.map((a) => (
              <li key={a.id} className="flex justify-between gap-2 px-4 py-3 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-bold">{a.description}</span>
                  <span className="text-xs text-muted">última em {a.date ? formatShortDate(a.date) : "—"}</span>
                </span>
                <span className="shrink-0 font-bold">{formatBRL(a.amountCents)}/mês</span>
              </li>
            ))}
          </ul>
          <p className="px-4 pb-3 text-xs text-muted">
            Total: {formatBRL(assinaturas.reduce((s2, a) => s2 + a.amountCents, 0))}/mês. Marque “Recorrente” no lançamento para aparecer aqui.
          </p>
        </section>
      )}
    </>
  );
}
