import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatShortDate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import {
  commitments,
  faturaAberta,
  getStatement,
  listCards,
} from "@/server/cards";
import { FormAcao } from "@/components/FormAcao";
import { somarMeses } from "@/lib/card";
import { anteciparAction, corrigirPagasAction } from "./actions";
import { nomeFatura, nomeFaturaDoCartao, SITUACAO } from "./ui";

export const metadata: Metadata = { title: "Cartões" };

export default async function CartoesPage() {
  const user = await requireUser();
  const hoje = todayISO();
  const [cards, comp] = await Promise.all([
    listCards(db, user.id),
    commitments(db, user.id, 6, hoje),
  ]);
  const faturas = await Promise.all(
    cards.map((c) =>
      getStatement(db, user.id, c.id, faturaAberta(c, hoje), hoje),
    ),
  );
  const maior = Math.max(1, ...comp.linhas.map((l) => l.parcelasCents));

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">
        Cartões
      </h1>

      {cards.length === 0 ? (
        <Link
          href="/contas"
          className="rounded-2xl border border-dashed border-line bg-surface p-4 text-sm"
        >
          <span className="block font-bold">Nenhum cartão cadastrado</span>
          <span className="text-muted">
            Em Contas, crie uma conta do tipo “Cartão de crédito” com dia de
            fechamento e vencimento.
          </span>
        </Link>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {cards.map((c, i) => {
            const f = faturas[i]!;
            const usoPct = c.creditLimitCents
              ? Math.min(
                  100,
                  Math.round((c.dividaCents / c.creditLimitCents) * 100),
                )
              : null;
            return (
              <Link
                key={c.id}
                href={`/cartoes/${c.id}`}
                className="rise flex flex-col gap-3 rounded-3xl bg-hero p-5 text-hero-text"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-sm text-hero-muted">
                      {c.name} · fatura de {nomeFaturaDoCartao(c, f.mes)}
                    </span>
                    <span className="text-3xl font-extrabold tracking-tight">
                      {formatBRL(f.totalCents)}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${SITUACAO[f.situacao].hero}`}
                  >
                    {SITUACAO[f.situacao].label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-hero-muted">
                  <span>
                    Fecha{" "}
                    <strong className="text-hero-text">
                      {formatShortDate(f.fechamento)}
                    </strong>
                  </span>
                  <span>
                    Vence{" "}
                    <strong className="text-hero-text">
                      {formatShortDate(f.vencimento)}
                    </strong>
                  </span>
                </div>
                {usoPct !== null && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs text-hero-muted">
                      <span>Limite usado {formatBRL(c.dividaCents)}</span>
                      <span>
                        disponível {formatBRL(c.disponivelCents ?? 0)}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="bar-in h-full rounded-full bg-mint"
                        style={{ width: `${usoPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section
          aria-label="Renda comprometida"
          className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-bold">
              Parcelas nas próximas faturas
            </h2>
            <span className="text-xs text-muted">
              {comp.rendaCents ? "% da renda" : "valores"}
            </span>
          </div>
          <ul
            className="grid grid-cols-6 items-end gap-2"
            style={{ height: 120 }}
          >
            {comp.linhas.map((l) => {
              const h = Math.max(3, Math.round((l.parcelasCents / maior) * 80));
              const alto = l.percentual !== null && l.percentual >= 30;
              return (
                <li
                  key={l.mes}
                  className="flex h-full flex-col items-center justify-end gap-1"
                  aria-label={`${nomeFatura(l.mes)}: ${formatBRL(l.parcelasCents)}`}
                >
                  <span
                    className={`text-[11px] font-bold ${alto ? "text-warn-text" : ""}`}
                  >
                    {l.percentual !== null
                      ? `${l.percentual}%`
                      : l.parcelasCents
                        ? `${Math.round(l.parcelasCents / 100)}`
                        : "0"}
                  </span>
                  <div
                    className={`w-full rounded-md ${l.parcelasCents ? (alto ? "bg-warn" : "bg-ink") : "bg-line"}`}
                    style={{ height: h }}
                  />
                </li>
              );
            })}
          </ul>
          <div className="grid grid-cols-6 gap-2 text-center text-[11px] text-muted">
            {comp.linhas.map((l) => (
              <span key={l.mes}>{nomeFatura(l.mes, true)}</span>
            ))}
          </div>
          <p className="text-xs text-muted">
            Total ainda a pagar em parcelas:{" "}
            <strong className="text-ink">
              {formatBRL(comp.totalFuturoCents)}
            </strong>
            .
            {comp.rendaCents
              ? " Acima de 30% da renda, a barra fica laranja."
              : " "}
            {!comp.rendaCents && (
              <Link href="/ajustes" className="font-bold text-accent">
                Informe sua renda em Ajustes para ver o percentual.
              </Link>
            )}
          </p>
        </section>

        {comp.planos.length > 0 && (
          <section
            aria-label="Parcelamentos ativos"
            className="overflow-hidden rounded-2xl border border-line bg-surface"
          >
            <h2 className="px-4 pb-1 pt-3 text-[15px] font-bold">
              Parcelamentos ativos
            </h2>
            <ul className="divide-y divide-line">
              {comp.planos.map((p) => {
                const pagas = p.installments - p.restantes;
                return (
                  <li key={p.id}>
                    <Link
                      href={`/movimentacoes/${p.transactionId}`}
                      className="flex flex-col gap-1.5 px-4 py-3"
                    >
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="truncate font-bold">
                          {p.description}
                        </span>
                        <span className="shrink-0 font-bold">
                          {formatBRL(p.restanteCents)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.round((pagas / p.installments) * 100)}%`,
                          }}
                        />
                      </div>
                      <span className="text-xs text-muted">
                        {pagas} de {p.installments} · faltam {p.restantes} ·
                        termina na fatura de{" "}
                        {p.ultima ? nomeFatura(p.ultima) : "—"}
                      </span>
                    </Link>
                    {(() => {
                      const card = cards.find((c) => c.id === p.accountId);
                      if (!card) return null;
                      const aberta = faturaAberta(card, hoje);
                      return (
                        <details className="px-4 pb-3">
                          <summary className="hint cursor-pointer">
                            Corrigir parcelas pagas ou antecipar
                          </summary>
                          <FormAcao
                            action={corrigirPagasAction}
                            botao="Corrigir"
                            primario={false}
                            className="mt-2"
                          >
                            <input type="hidden" name="planId" value={p.id} />
                            <label className="field w-48">
                              Parcelas pagas antes do app
                              <input
                                name="pagasAntes"
                                type="number"
                                min={0}
                                max={p.installments - 1}
                                defaultValue={p.paidBefore}
                                className="input"
                              />
                            </label>
                          </FormAcao>
                          <p className="hint mt-1">
                            Conte só as faturas que já venceram e foram pagas.
                          </p>
                          {p.restantes >= 2 && (
                            <>
                              <FormAcao
                                action={anteciparAction}
                                botao="Antecipar"
                                primario={false}
                                className="mt-3"
                              >
                                <input
                                  type="hidden"
                                  name="planId"
                                  value={p.id}
                                />
                                <label className="field">
                                  Na fatura de
                                  <select name="fatura" className="input">
                                    {[0, 1].map((i) => {
                                      const f = somarMeses(aberta, i);
                                      return (
                                        <option key={f} value={f}>
                                          {nomeFaturaDoCartao(card, f, true)}
                                        </option>
                                      );
                                    })}
                                  </select>
                                </label>
                                <label className="field w-32">
                                  Desconto
                                  <input
                                    name="desconto"
                                    inputMode="decimal"
                                    className="input"
                                    placeholder="0,00"
                                  />
                                </label>
                              </FormAcao>
                              <p className="hint mt-1">
                                As parcelas a partir dessa fatura viram uma só,
                                com o desconto que o banco der.
                              </p>
                            </>
                          )}
                        </details>
                      );
                    })()}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
