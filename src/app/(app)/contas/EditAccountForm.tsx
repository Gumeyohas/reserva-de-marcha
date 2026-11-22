"use client";

import { useActionState } from "react";
import { avisar } from "@/components/Avisos";
import { editarConta, type FormState } from "./actions";

/** Editar nome, saldo de hoje e (no cartão) limite, fechamento e vencimento. */
export function EditAccountForm({
  conta,
  hoje,
}: {
  conta: { id: string; name: string; type: string; balance: string; creditLimit: string; closingDay: number | null; dueDay: number | null };
  hoje: string;
}) {
  const [state, action, pending] = useActionState(async (prev: FormState, form: FormData) => {
    const r = await editarConta(prev, form);
    if (r?.ok) avisar(r.message);
    return r;
  }, null);
  const cartao = conta.type === "cartao_credito";
  const hojeCurto = `${hoje.slice(8, 10)}/${hoje.slice(5, 7)}`;
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-line bg-ground/50 px-4 py-4">
      <input type="hidden" name="id" value={conta.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field">
          Nome
          <input name="name" defaultValue={conta.name} required className="input" />
        </label>
        <label className="field">
          {cartao ? `Quanto você deve hoje (${hojeCurto})` : `Saldo de hoje (${hojeCurto})`}
          <input name="balance" inputMode="decimal" defaultValue={conta.balance} className="input" />
        </label>
      </div>
      <p className="hint">
        {cartao
          ? "O limite usado que aparece hoje no app do cartão (total devido, incluindo parcelas futuras). O app ajusta para bater com esse valor, mantendo todos os lançamentos."
          : "Digite o valor que aparece hoje no app do banco ou do benefício. O app ajusta o saldo inicial para bater com esse valor, mantendo todos os lançamentos."}
      </p>
      {cartao && (
        <div className="grid grid-cols-3 gap-2">
          <label className="field">
            Limite
            <input name="creditLimit" inputMode="decimal" defaultValue={conta.creditLimit} className="input" />
          </label>
          <label className="field">
            Fecha dia
            <input name="closingDay" inputMode="numeric" required defaultValue={conta.closingDay ?? ""} className="input" />
          </label>
          <label className="field">
            Vence dia
            <input name="dueDay" inputMode="numeric" required defaultValue={conta.dueDay ?? ""} className="input" />
          </label>
        </div>
      )}
      {state && !state.ok && (
        <p role="status" className="pop rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
          {state.message}
        </p>
      )}
      <button disabled={pending} aria-busy={pending} className="btn btn-primary self-start">
        Salvar alterações
      </button>
    </form>
  );
}
