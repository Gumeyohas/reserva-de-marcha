"use client";

import { useActionState, useState } from "react";
import { ACCOUNT_TYPES } from "@/lib/accounts";
import { criarConta, criarInstituicao, type FormState } from "./actions";

const input = "h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]";
const label = "flex flex-col gap-1 text-[13px] font-semibold";

function Feedback({ state }: { state: FormState }) {
  if (!state) return null;
  return (
    <p role="status" className={`rounded-xl px-3 py-2 text-sm font-semibold ${state.ok ? "bg-accent-soft text-accent-strong" : "bg-warn-soft text-warn-text"}`}>
      {state.message}
    </p>
  );
}

export function AccountForm({ institutions }: { institutions: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(criarConta, null);
  const [tipo, setTipo] = useState("corrente");
  const cartao = tipo === "cartao_credito";
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className={label}>
        Nome
        <input name="name" required maxLength={60} placeholder="Ex.: Nubank conta" className={input} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Instituição
          <select name="institutionId" required className={input}>
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Tipo
          <select name="type" value={tipo} onChange={(e) => setTipo(e.target.value)} className={input}>
            {Object.entries(ACCOUNT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          {cartao ? "Saldo devedor inicial" : "Saldo inicial"}
          <input name="openingBalance" inputMode="decimal" placeholder="0,00" className={input} />
        </label>
        <label className={label}>
          Data do saldo
          <input name="openingDate" type="date" className={input} />
        </label>
      </div>
      {cartao && (
        <div className="grid grid-cols-3 gap-2">
          <label className={label}>
            Limite
            <input name="creditLimit" inputMode="decimal" placeholder="0,00" className={input} />
          </label>
          <label className={label}>
            Fecha dia
            <input name="closingDay" inputMode="numeric" required className={input} />
          </label>
          <label className={label}>
            Vence dia
            <input name="dueDay" inputMode="numeric" required className={input} />
          </label>
        </div>
      )}
      {cartao && <p className="text-xs text-muted">Informe a dívida do cartão como valor negativo (ex.: -1.120,40).</p>}
      <Feedback state={state} />
      <button disabled={pending} className="h-11 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
        {pending ? "Salvando…" : "Adicionar conta"}
      </button>
    </form>
  );
}

export function InstitutionForm() {
  const [state, action, pending] = useActionState(criarInstituicao, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="inst-name">
          Nome da instituição
        </label>
        <input id="inst-name" name="name" required maxLength={60} placeholder="Nova instituição" className={input} />
        <label className="sr-only" htmlFor="inst-kind">
          Tipo
        </label>
        <select id="inst-kind" name="kind" className={`${input} w-36`}>
          <option value="banco">Banco</option>
          <option value="beneficio">Benefício</option>
          <option value="corretora">Corretora</option>
          <option value="outro">Outro</option>
        </select>
      </div>
      <Feedback state={state} />
      <button disabled={pending} className="h-11 rounded-xl border border-line bg-surface font-bold disabled:opacity-60">
        Adicionar instituição
      </button>
    </form>
  );
}
