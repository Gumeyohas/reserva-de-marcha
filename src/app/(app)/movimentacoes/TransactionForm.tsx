"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import type { PaymentMethod, TransactionKind } from "@/db/schema";
import { PAYMENT_LABEL } from "@/lib/ledger";
import type { Sugestao } from "@/lib/merchant";
import { salvarLancamento, sugerir } from "./actions";

export interface ContaOpcao {
  id: string;
  name: string;
  type: string;
  institutionName: string;
}
export interface CategoriaOpcao {
  id: string;
  name: string;
  kind: "despesa" | "receita" | "investimento";
  children: { id: string; name: string }[];
}
export interface Inicial {
  id?: string;
  kind: TransactionKind;
  accountId: string;
  toAccountId: string | null;
  amount: string;
  date: string;
  description: string;
  categoryId: string | null;
  paymentMethod: PaymentMethod | null;
  status: "pago" | "pendente";
  aConfirmar: boolean;
  recurring: boolean;
  notes: string;
}

const input = "h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]";
const label = "flex flex-col gap-1 text-[13px] font-semibold";

/** Forma de pagamento mais provável para cada tipo de conta (você pode trocar). */
function metodoPadrao(tipo: string | undefined): PaymentMethod | "" {
  if (tipo === "cartao_credito") return "credito";
  if (tipo === "vale_refeicao" || tipo === "vale_transporte") return "beneficio";
  if (tipo === "dinheiro") return "dinheiro";
  return "";
}

const TIPOS: { v: TransactionKind; l: string }[] = [
  { v: "despesa", l: "Despesa" },
  { v: "receita", l: "Receita" },
  { v: "transferencia", l: "Transferência" },
];

export function TransactionForm({ inicial, contas, categorias }: { inicial: Inicial; contas: ContaOpcao[]; categorias: CategoriaOpcao[] }) {
  const [state, action, pending] = useActionState(salvarLancamento, null);
  const [kind, setKind] = useState<TransactionKind>(inicial.kind);
  const [accountId, setAccountId] = useState(inicial.accountId);
  const [categoryId, setCategoryId] = useState(inicial.categoryId ?? "");
  const [metodo, setMetodo] = useState<string>(inicial.paymentMethod ?? metodoPadrao(contas.find((c) => c.id === inicial.accountId)?.type));
  const [sugestao, setSugestao] = useState<(Sugestao & { nome: string }) | null>(null);
  const [, startTransition] = useTransition();
  const categoriaManual = useRef(Boolean(inicial.categoryId));

  const todasCats = categorias.flatMap((c) => [{ id: c.id, name: c.name, kind: c.kind }, ...c.children.map((f) => ({ id: f.id, name: f.name, kind: c.kind }))]);
  const catsDoTipo = categorias.filter((c) => (kind === "receita" ? c.kind === "receita" : c.kind !== "receita"));

  function trocarConta(id: string) {
    setAccountId(id);
    setMetodo(metodoPadrao(contas.find((c) => c.id === id)?.type));
  }

  function aoSairDaDescricao(texto: string) {
    if (kind === "transferencia" || texto.trim().length < 2) return;
    startTransition(async () => {
      const s = await sugerir(texto);
      const cat = s && todasCats.find((c) => c.id === s.categoryId);
      if (!s || !cat) {
        setSugestao(null);
        return;
      }
      setSugestao({ ...s, nome: cat.name });
      // Só preenche sozinho se você ainda não escolheu uma categoria
      if (!categoriaManual.current) setCategoryId(s.categoryId);
    });
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      {inicial.id && <input type="hidden" name="id" value={inicial.id} />}
      <input type="hidden" name="kind" value={kind} />

      <fieldset className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1">
        <legend className="sr-only">Tipo de lançamento</legend>
        {TIPOS.map((t) => (
          <button
            key={t.v}
            type="button"
            aria-pressed={kind === t.v}
            onClick={() => {
              setKind(t.v);
              if (t.v === "transferencia") setCategoryId("");
            }}
            className={`min-h-11 rounded-xl text-sm font-bold ${kind === t.v ? "bg-surface text-ink shadow-sm" : "text-muted"}`}
          >
            {t.l}
          </button>
        ))}
      </fieldset>

      <label className={label}>
        Valor
        <div className="flex h-16 items-center gap-2 rounded-2xl border border-line bg-surface px-4 focus-within:border-accent">
          <span className="text-lg font-bold text-muted">R$</span>
          <input
            name="amount"
            inputMode="decimal"
            required
            defaultValue={inicial.amount}
            placeholder="0,00"
            autoFocus={!inicial.id}
            className="w-full bg-transparent text-3xl font-extrabold tracking-tight outline-none"
          />
        </div>
      </label>

      <label className={label}>
        Descrição
        <input
          name="description"
          required
          maxLength={120}
          defaultValue={inicial.description}
          placeholder={kind === "transferencia" ? "Ex.: Pagamento da fatura Nubank" : "Ex.: Armazém Urbano"}
          onBlur={(e) => aoSairDaDescricao(e.target.value)}
          className={input}
        />
      </label>

      {kind === "despesa" && !inicial.id && contas.find((c) => c.id === accountId)?.type === "cartao_credito" && (
        <a href={`/cartoes/${accountId}/parcelada`} className="-mb-2 rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold">
          Compra parcelada? <span className="text-accent">Registrar como parcelamento</span>
        </a>
      )}
      <div className={kind === "transferencia" ? "grid grid-cols-2 gap-2" : ""}>
        <label className={label}>
          {kind === "receita" ? "Entrou em" : kind === "transferencia" ? "Saiu de" : "Pago com"}
          <select name="accountId" value={accountId} onChange={(e) => trocarConta(e.target.value)} required className={input}>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.institutionName}
              </option>
            ))}
          </select>
        </label>
        {kind === "transferencia" && (
          <label className={label}>
            Entrou em
            <select name="toAccountId" defaultValue={inicial.toAccountId ?? ""} required className={input}>
              <option value="" disabled>
                Escolha
              </option>
              {contas
                .filter((c) => c.id !== accountId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.institutionName}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>

      {kind === "transferencia" ? (
        <p className="rounded-xl bg-accent-soft px-3 py-2 text-xs font-semibold text-accent-strong">
          Transferência entre suas contas não conta como gasto. Pagar a fatura do cartão é uma transferência da conta para o cartão.
        </p>
      ) : (
        <label className={label}>
          <span className="flex items-center justify-between">
            Categoria
            {sugestao && (
              <span className="text-xs font-semibold text-accent">
                Sugestão: {sugestao.nome} {sugestao.origem === "aprendido" ? "· aprendido com você" : ""}
              </span>
            )}
          </span>
          <select
            name="categoryId"
            value={categoryId}
            onChange={(e) => {
              categoriaManual.current = true;
              setCategoryId(e.target.value);
            }}
            className={input}
          >
            <option value="">Sem categoria</option>
            {catsDoTipo.map((c) =>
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
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Data
          <input name="date" type="date" defaultValue={inicial.date} className={input} />
        </label>
        <label className={label}>
          Forma de pagamento
          <select name="paymentMethod" value={metodo} onChange={(e) => setMetodo(e.target.value)} className={input}>
            <option value="">Não sei / a confirmar</option>
            {Object.entries(PAYMENT_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Situação
          <select name="status" defaultValue={inicial.status} className={input}>
            <option value="pago">Pago / recebido</option>
            <option value="pendente">Pendente / previsto</option>
          </select>
        </label>
        <div className="flex flex-col justify-end gap-1">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="recurring" defaultChecked={inicial.recurring} className="h-5 w-5 accent-[var(--accent)]" />
            Recorrente
          </label>
        </div>
      </div>

      <label className="flex min-h-11 items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
        <input type="checkbox" name="aConfirmar" defaultChecked={inicial.aConfirmar} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" />
        <span>
          <strong className="block">A confirmar</strong>
          <span className="text-muted">Use quando faltar a data, o valor exato ou a forma de pagamento. Vai para a lista de pendências.</span>
        </span>
      </label>

      <label className={label}>
        Observações
        <textarea name="notes" defaultValue={inicial.notes} maxLength={500} rows={2} className="rounded-xl border border-line bg-surface px-3 py-2 text-[15px]" />
      </label>

      {state && !state.ok && (
        <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
          {state.message}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <button disabled={pending} aria-busy={pending} className="h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
          {pending ? "Salvando…" : inicial.id ? "Salvar alterações" : "Salvar lançamento"}
        </button>
        {!inicial.id && (
          <button name="depois" value="anexar" disabled={pending} aria-busy={pending} className="h-11 rounded-xl border border-line font-bold disabled:opacity-60">
            Salvar e anexar comprovante
          </button>
        )}
      </div>
    </form>
  );
}
