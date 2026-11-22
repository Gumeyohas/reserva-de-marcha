"use client";

import { useActionState, useState } from "react";
import { ACCOUNT_TYPES } from "@/lib/accounts";
import { criarConta, criarInstituicao, type FormState } from "./actions";

const input = "input";
const label = "flex flex-col gap-1 text-[13px] font-semibold";

function Feedback({ state }: { state: FormState }) {
  if (!state) return null;
  return (
    <p role="status" className={`pop rounded-xl px-3 py-2 text-sm font-semibold ${state.ok ? "bg-accent-soft text-accent-strong" : "bg-warn-soft text-warn-text"}`}>
      {state.message}
    </p>
  );
}

export function AccountForm({ institutions, hoje }: { institutions: { id: string; name: string }[]; hoje: string }) {
  const [state, action, pending] = useActionState(criarConta, null);
  const [tipo, setTipo] = useState("corrente");
  const [outraData, setOutraData] = useState(false);
  const hojeCurto = `${hoje.slice(8, 10)}/${hoje.slice(5, 7)}`;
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
      {cartao && (
        <div className="grid grid-cols-3 gap-2">
          <label className={label}>
            Limite
            <input name="creditLimit" inputMode="decimal" placeholder="0,00" className={input} />
          </label>
          <label className={label}>
            Fecha dia
            <input name="closingDay" inputMode="numeric" required placeholder="29" className={input} />
          </label>
          <label className={label}>
            Vence dia
            <input name="dueDay" inputMode="numeric" required placeholder="5" className={input} />
          </label>
        </div>
      )}
      {tipo === "terceiros" && (
        <p className="rounded-xl bg-accent-soft px-3 py-2 text-[13px] text-accent-strong">
          Para a conta de outra pessoa que você usa (ex.: do seu pai). O saldo não entra no seu dinheiro livre e os seus gastos nela ficam separados: aparecem em
          Movimentações, mas não somam nas suas despesas nem no orçamento.
        </p>
      )}
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-ground/60 p-3">
        <label className={label}>
          {cartao ? "Quanto você deve hoje no cartão" : `Saldo de hoje (${hojeCurto})`}
          <input name="openingBalance" inputMode="decimal" placeholder="0,00" className={input} />
        </label>
        <p className="hint">
          {cartao
            ? "Limite usado que aparece hoje no app do cartão (ex.: 1.120,40). Vai importar a fatura? Deixe 0 e depois ajuste em Editar: o app desconta o que foi importado."
            : "O valor que aparece hoje no app do banco. Vai importar o extrato? Pode deixar 0: o app ajusta pelo saldo do extrato."}
        </p>
        {outraData ? (
          <label className={label}>
            Esse saldo era de qual dia?
            <input name="openingDate" type="date" defaultValue={hoje} max={hoje} className={input} />
          </label>
        ) : (
          <>
            <input type="hidden" name="openingDate" value={hoje} />
            <button type="button" onClick={() => setOutraData(true)} className="w-fit text-[13px] font-bold text-accent">
              Saldo de outro dia?
            </button>
          </>
        )}
      </div>
      <Feedback state={state} />
      <button disabled={pending} aria-busy={pending} className="btn btn-primary">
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
      <button disabled={pending} aria-busy={pending} className="btn">
        Adicionar instituição
      </button>
    </form>
  );
}
