"use client";

import { useActionState, useMemo, useState } from "react";
import { cronograma, faturaDaCompra, faturaQueVenceEm, mesDeVencimento, parcelasJaVencidas } from "@/lib/card";
import { formatBRL, parseBRL } from "@/lib/money";
import type { CategoriaOpcao } from "../../../movimentacoes/TransactionForm";
import { criarParcelamento } from "../../actions";

const input =
  "h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]";
const label = "flex flex-col gap-1 text-[13px] font-semibold";

function mesCurto(m: string) {
  const [y, mm] = m.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  })
    .format(new Date(Date.UTC(y, mm - 1, 15)))
    .replace(".", "");
}

export function InstallmentForm({
  cardId,
  closingDay,
  dueDay,
  faturaAtual,
  hoje,
  categorias,
  disponivelCents = null,
}: {
  cardId: string;
  closingDay: number;
  dueDay: number;
  faturaAtual: string;
  hoje: string;
  categorias: CategoriaOpcao[];
  disponivelCents?: number | null;
}) {
  const [state, action, pending] = useActionState(criarParcelamento, null);
  const [modo, setModo] = useState<"total" | "parcela">("total");
  const [valor, setValor] = useState("");
  const [parcelas, setParcelas] = useState("2");
  const [data, setData] = useState(hoje);
  const [primeira, setPrimeira] = useState("");
  const [pagasAntes, setPagasAntes] = useState<string | null>(null);

  const calc = useMemo(() => {
    const v = parseBRL(valor);
    const n = Number(parcelas);
    if (
      !v ||
      v <= 0 ||
      !Number.isInteger(n) ||
      n < 2 ||
      n > 48 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data)
    )
      return null;
    // `primeira` é o mês de VENCIMENTO escolhido na tela; o plano guarda o mês de fechamento
    const primeiraFatura = /^\d{4}-\d{2}$/.test(primeira)
      ? faturaQueVenceEm(primeira, closingDay, dueDay)
      : faturaDaCompra(data, closingDay);
    // Sugestão: só as parcelas de faturas que já venceram foram pagas. A fatura fechada que ainda vai vencer não está paga.
    const sugeridas = parcelasJaVencidas(n, primeiraFatura, closingDay, dueDay, hoje);
    const pagas =
      pagasAntes === null
        ? sugeridas
        : Math.min(n - 1, Math.max(0, Number(pagasAntes) || 0));
    const total = modo === "parcela" ? v * n : v;
    return {
      total,
      primeiraFatura,
      sugeridas,
      pagas,
      lista: cronograma({
        totalCents: total,
        parcelas: n,
        primeiraFatura,
        pagasAntes: pagas,
      }),
    };
  }, [
    valor,
    parcelas,
    data,
    primeira,
    pagasAntes,
    modo,
    closingDay,
    dueDay,
    hoje,
  ]);

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="accountId" value={cardId} />
      <input type="hidden" name="modo" value={modo} />
      <input type="hidden" name="pagasAntes" value={calc?.pagas ?? 0} />

      <label className={label}>
        Descrição
        <input
          name="description"
          required
          maxLength={120}
          placeholder="Ex.: Óticas Fuel"
          className={input}
        />
      </label>

      <fieldset className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-2 p-1">
        <legend className="sr-only">O valor informado é</legend>
        {(["total", "parcela"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={modo === m}
            onClick={() => setModo(m)}
            className={`min-h-11 rounded-xl text-sm font-bold ${modo === m ? "bg-surface shadow-sm" : "text-muted"}`}
          >
            {m === "total" ? "Valor total" : "Valor da parcela"}
          </button>
        ))}
      </fieldset>

      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <label className={label}>
          {modo === "total" ? "Valor total da compra" : "Valor de cada parcela"}
          <input
            name="valor"
            inputMode="decimal"
            required
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
            className={input}
          />
        </label>
        <label className={label}>
          Parcelas
          <input
            name="parcelas"
            type="number"
            min={2}
            max={48}
            required
            value={parcelas}
            onChange={(e) => setParcelas(e.target.value)}
            className={input}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Data da compra
          <input
            name="date"
            type="date"
            required
            value={data}
            onChange={(e) => setData(e.target.value)}
            className={input}
          />
        </label>
        <label className={label}>
          Fatura da 1ª parcela (mês do vencimento)
          <input
            type="month"
            value={
              primeira ||
              (calc
                ? mesDeVencimento(calc.primeiraFatura, closingDay, dueDay)
                : "")
            }
            onChange={(e) => setPrimeira(e.target.value)}
            className={input}
          />
          <input
            type="hidden"
            name="primeiraFatura"
            value={calc?.primeiraFatura ?? ""}
          />
        </label>
      </div>

      <label className={label}>
        Parcelas já pagas antes de usar o app
        <input
          type="number"
          min={0}
          max={47}
          value={pagasAntes ?? String(calc?.sugeridas ?? 0)}
          onChange={(e) => setPagasAntes(e.target.value)}
          className={input}
        />
        <span className="text-xs font-normal text-muted">
          Conte só as faturas que já venceram e você pagou. Uma fatura fechada
          que ainda vai vencer não conta. Ex.: compra em 4/10 com a 4ª parcela
          na fatura que ainda vai vencer: informe 3.
        </span>
      </label>

      <label className={label}>
        Categoria
        <select name="categoryId" defaultValue="" className={input}>
          <option value="">Sem categoria</option>
          {categorias
            .filter((c) => c.kind !== "receita")
            .map((c) =>
              c.children.length ? (
                <optgroup key={c.id} label={c.name}>
                  <option value={c.id}>{c.name} (geral)</option>
                  {c.children.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ),
            )}
        </select>
      </label>

      {calc && (
        <section
          aria-label="Prévia das parcelas"
          className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4"
        >
          <div className="flex justify-between text-sm">
            <span className="font-bold">Prévia</span>
            <span className="text-muted">
              Total {formatBRL(calc.total)} · fica a pagar{" "}
              <strong className="text-ink">
                {formatBRL(calc.lista.reduce((s, p) => s + p.valorCents, 0))}
              </strong>
            </span>
          </div>
          <ul className="grid grid-cols-3 gap-1.5 text-xs">
            {calc.lista.slice(0, 12).map((p) => (
              <li
                key={p.numero}
                className={`rounded-lg px-2 py-1.5 ${p.fatura === faturaAtual ? "bg-accent-soft text-accent-strong" : "bg-surface-2"}`}
              >
                <strong>{p.numero}ª</strong> vence{" "}
                {mesCurto(mesDeVencimento(p.fatura, closingDay, dueDay))}
                <span className="block">{formatBRL(p.valorCents)}</span>
              </li>
            ))}
          </ul>
          {calc.lista.length > 12 && (
            <span className="text-xs text-muted">
              + {calc.lista.length - 12} parcelas
            </span>
          )}
        </section>
      )}

      {calc &&
        disponivelCents !== null &&
        calc.lista.reduce((s, p) => s + p.valorCents, 0) > disponivelCents && (
          <p
            role="alert"
            className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text"
          >
            Passa do limite disponível ({formatBRL(disponivelCents)}): o cartão
            prende o total da compra, não só a parcela.
          </p>
        )}

      {state && !state.ok && (
        <p
          role="alert"
          className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text"
        >
          {state.message}
        </p>
      )}
      <button
        disabled={pending}
        aria-busy={pending}
        className="h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink"
      >
        {pending ? "Salvando…" : "Salvar compra parcelada"}
      </button>
      <p className="text-xs text-muted">
        A compra entra como uma despesa na data em que foi feita; as parcelas
        aparecem em cada fatura e em “renda comprometida”.
      </p>
    </form>
  );
}
