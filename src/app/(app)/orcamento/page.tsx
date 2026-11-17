import type { Metadata } from "next";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import type { Situacao } from "@/lib/budget";
import { formatShortDate, todayISO } from "@/lib/dates";
import { deslocarMes, nomeMes } from "@/lib/mes";
import { formatBRL } from "@/lib/money";
import { budgetOverview } from "@/server/budget";
import { salvarLimite } from "./actions";

export const metadata: Metadata = { title: "Orçamento" };

const COR: Record<Situacao, string> = {
  ok: "var(--accent)",
  perto: "var(--warn)",
  passou: "var(--warn)",
  "sem-limite": "var(--muted)",
};
const TEXTO: Record<Situacao, string> = {
  ok: "",
  perto: "Perto do limite",
  passou: "Passou do limite",
  "sem-limite": "",
};

function reais(c: number | null) {
  return c ? formatBRL(c).replace("R$", "").trim() : "";
}

function Seta({ d }: { d: string }) {
  return (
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
}

export default async function OrcamentoPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const hoje = todayISO();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "")
    ? sp.mes!
    : hoje.slice(0, 7);
  const o = await budgetOverview(db, user.id, mes, hoje);
  const pctGeral = o.planejadoCents
    ? Math.round((o.usadoNoPlanejadoCents / o.planejadoCents) * 100)
    : null;
  const comLimite = o.linhas.filter((l) => l.limiteCents !== null);
  const semLimiteComGasto = o.linhas.filter(
    (l) => l.limiteCents === null && l.usadoCents > 0,
  );
  const resto = o.linhas.filter(
    (l) => l.limiteCents === null && l.usadoCents === 0,
  );

  const linha = (l: (typeof o.linhas)[number]) => (
    <li
      key={l.categoryId}
      className="grid grid-cols-2 items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.6fr)]"
    >
      <span className="flex min-w-0 items-center gap-2 font-bold">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 shrink-0 rounded-sm"
          style={{ background: l.cor }}
        />
        <span className="truncate">{l.nome}</span>
      </span>
      <span className="text-right font-extrabold">
        {formatBRL(l.usadoCents)}
      </span>
      <span className="col-span-2 flex flex-col gap-1 lg:col-span-1">
        {l.limiteCents ? (
          <>
            <span className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <span
                className="bar-in block h-full rounded-full"
                style={{
                  width: `${Math.min(100, l.percentual ?? 0)}%`,
                  background: COR[l.situacao],
                }}
              />
            </span>
            <span
              className={`text-xs ${l.situacao === "ok" ? "text-muted" : "font-bold text-warn-text"}`}
            >
              {l.percentual}% —{" "}
              {l.disponivelCents! >= 0
                ? `restam ${formatBRL(l.disponivelCents!)}`
                : `${formatBRL(-l.disponivelCents!)} acima`}
              {TEXTO[l.situacao] && ` — ${TEXTO[l.situacao]}`}
            </span>
          </>
        ) : (
          <span className="text-xs text-muted">Sem limite</span>
        )}
      </span>
      <span className="hidden text-right text-sm text-muted lg:block">
        {formatBRL(l.projecaoCents)}
      </span>
      <FormAcao
        action={salvarLimite}
        botao="Salvar"
        primario={false}
        className="col-span-2 lg:col-span-1"
        rotuloBotao={`Salvar limite de ${l.nome}`}
      >
        <input type="hidden" name="categoryId" value={l.categoryId} />
        <label className="sr-only" htmlFor={`lim-${l.categoryId}`}>
          Limite mensal de {l.nome}
        </label>
        <input
          id={`lim-${l.categoryId}`}
          name="limite"
          inputMode="decimal"
          placeholder="Sem limite"
          defaultValue={reais(l.limiteCents)}
          className="input w-32 grow"
        />
      </FormAcao>
    </li>
  );

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">
          Orçamento
        </h1>
        <nav
          aria-label="Mês"
          className="card flex items-center gap-1 rounded-2xl p-1"
        >
          <Link
            href={`/orcamento?mes=${deslocarMes(mes, -1)}`}
            aria-label="Mês anterior"
            className="btn btn-ghost btn-icon"
          >
            <Seta d="M15 18l-6-6 6-6" />
          </Link>
          <span className="min-w-40 text-center font-extrabold first-letter:uppercase">
            {nomeMes(mes)}
          </span>
          <Link
            href={`/orcamento?mes=${deslocarMes(mes, 1)}`}
            aria-label="Próximo mês"
            className="btn btn-ghost btn-icon"
          >
            <Seta d="M9 18l6-6-6-6" />
          </Link>
        </nav>
      </header>

      {o.alertas.length > 0 && (
        <p
          role="status"
          className="pop flex flex-wrap gap-x-3 gap-y-1 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn-text"
        >
          <strong>Atenção:</strong>
          {o.alertas.map((a) => (
            <span key={a.categoryId}>
              {a.nome}{" "}
              {a.situacao === "passou"
                ? "passou do limite"
                : "está perto do limite"}{" "}
              ({a.percentual}%)
            </span>
          ))}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section
          aria-label="Planejado e usado"
          className="rise card flex flex-col gap-3 p-5"
        >
          <h2 className="font-extrabold">Planejado e usado</h2>
          {o.planejadoCents === 0 ? (
            <p className="text-sm text-muted">
              Nenhum limite ainda. Defina limites nas categorias abaixo; o app
              avisa a partir de 80%.
            </p>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight">
                  {formatBRL(o.usadoNoPlanejadoCents)}
                </span>
                <span className="text-sm text-muted">
                  de {formatBRL(o.planejadoCents)}
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pctGeral ?? 0}
              >
                <div
                  className="bar-in h-full rounded-full"
                  style={{
                    width: `${Math.min(100, pctGeral ?? 0)}%`,
                    background:
                      (pctGeral ?? 0) >= 80 ? "var(--warn)" : "var(--accent)",
                  }}
                />
              </div>
              <p className="text-sm">
                Disponível:{" "}
                <strong>
                  {formatBRL(o.planejadoCents - o.usadoNoPlanejadoCents)}
                </strong>{" "}
                ({pctGeral}% usado)
              </p>
            </>
          )}
          <dl className="mt-auto grid grid-cols-2 gap-2 border-t border-line pt-3 text-sm">
            <div>
              <dt className="hint">Despesas do mês</dt>
              <dd className="font-bold">{formatBRL(o.despesasCents)}</dd>
            </div>
            <div>
              <dt className="hint">
                {o.atual ? "No ritmo atual, fecha em" : "Fechou em"}
              </dt>
              <dd className="font-bold">
                {formatBRL(o.projecaoDespesasCents)}
              </dd>
            </div>
          </dl>
        </section>

        <section
          aria-label="Saldo projetado"
          className="rise card flex flex-col gap-3 p-5 [animation-delay:60ms]"
        >
          <h2 className="font-extrabold">Saldo no fim do mês</h2>
          {o.futuro ? (
            <>
              <span
                className={`text-3xl font-extrabold tracking-tight ${o.futuro.saldoProjetadoCents < 0 ? "text-warn-text" : ""}`}
              >
                {formatBRL(o.futuro.saldoProjetadoCents)}
              </span>
              <dl className="flex flex-col gap-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Dinheiro livre hoje</dt>
                  <dd className="font-bold">
                    {formatBRL(o.futuro.livreHojeCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Entradas previstas</dt>
                  <dd className="font-bold text-accent">
                    + {formatBRL(o.futuro.receitasPendentesCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Despesas previstas</dt>
                  <dd className="font-bold">
                    − {formatBRL(o.futuro.despesasPendentesCents)}
                  </dd>
                </div>
                {o.futuro.faturas.map((f) => (
                  <div
                    key={f.nome + f.vencimento}
                    className="flex justify-between gap-2"
                  >
                    <dt className="text-muted">
                      Fatura {f.nome} ({formatShortDate(f.vencimento)})
                    </dt>
                    <dd className="font-bold">− {formatBRL(f.totalCents)}</dd>
                  </div>
                ))}
                {o.futuro.faturas.length === 0 && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">
                      Faturas que vencem até o fim do mês
                    </dt>
                    <dd className="font-bold">nenhuma</dd>
                  </div>
                )}
              </dl>
              <p className="hint">
                Previstas = lançamentos marcados como pendentes com data até o
                fim do mês. O salário do próximo mês não entra.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">
              A projeção é feita só para o mês atual.
            </p>
          )}
        </section>

        <section
          aria-label="Poupança"
          className="rise card flex flex-col gap-3 p-5 [animation-delay:120ms]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-extrabold">Poupança do mês</h2>
            <Link
              href="/ajustes"
              className="text-xs font-bold text-muted hover:text-ink"
            >
              Meta {formatBRL(o.metaPoupancaCents)}
            </Link>
          </div>
          {o.futuro ? (
            <>
              <span className="text-3xl font-extrabold tracking-tight text-accent">
                {formatBRL(o.futuro.poupancaPossivelCents)}
              </span>
              <p className="text-sm">
                {o.futuro.poupancaPossivelCents >= o.metaPoupancaCents
                  ? "Dá para guardar a meta inteira sem mexer no que já está comprometido."
                  : o.futuro.poupancaPossivelCents > 0
                    ? "É o que sobra depois das contas e faturas previstas. Guardar mais que isso usaria dinheiro já comprometido."
                    : "Este mês não sobra dinheiro livre depois das contas e faturas previstas. Melhor não guardar agora."}
              </p>
              <p className="hint">
                Conta: o menor valor entre a meta e o saldo projetado para o fim
                do mês.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Disponível para o mês atual.</p>
          )}
        </section>
      </div>

      <section
        aria-label="Limites por categoria"
        className="card overflow-hidden"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-2 pt-5">
          <h2 className="text-[17px] font-extrabold">Limites por categoria</h2>
          <span className="hint">
            Despesas já descontam reembolsos recebidos. Vazio ou zero remove o
            limite.
          </span>
        </div>
        <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-x-4 border-t border-line px-5 py-2.5 text-xs font-bold text-muted lg:grid">
          <span>Categoria</span>
          <span className="text-right">Usado</span>
          <span>Consumo</span>
          <span className="text-right">{o.atual ? "Projeção" : "Total"}</span>
          <span>Limite mensal</span>
        </div>
        <ul>{[...comLimite, ...semLimiteComGasto].map((l) => linha(l))}</ul>
        {resto.length > 0 && (
          <details className="border-t border-line">
            <summary className="cursor-pointer px-5 py-3 text-sm font-bold text-accent">
              Definir limite em outras categorias ({resto.length})
            </summary>
            <ul>{resto.map((l) => linha(l))}</ul>
          </details>
        )}
        {o.semCategoriaCents > 0 && (
          <p className="border-t border-line px-5 py-3 text-sm text-muted">
            {formatBRL(o.semCategoriaCents)} em despesas sem categoria neste
            mês.{" "}
            <Link
              href={`/movimentacoes?mes=${mes}&filtro=despesa`}
              className="font-bold text-accent"
            >
              Classificar
            </Link>
          </p>
        )}
      </section>
    </>
  );
}
