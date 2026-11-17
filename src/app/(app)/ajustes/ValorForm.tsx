"use client";

import { useActionState } from "react";
import { salvarValor } from "./actions";

/** Um valor em reais com botão Salvar (limite do auxílio-saúde, meta de poupança). */
export function ValorForm({ campo, rotulo, valor, dica }: { campo: "healthAllowance" | "savingsGoal"; rotulo: string; valor: string; dica: string }) {
  const [state, action, pending] = useActionState(salvarValor, null);
  const id = `valor-${campo}`;
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="campo" value={campo} />
      <label htmlFor={id} className="text-[13px] font-semibold">
        {rotulo}
      </label>
      <div className="flex gap-2">
        <input id={id} name="valor" inputMode="decimal" defaultValue={valor} className="input" />
        <button disabled={pending} aria-busy={pending} className="btn btn-primary shrink-0">
          Salvar
        </button>
      </div>
      <p className="hint">{dica}</p>
      {state && (
        <p role="status" className={`pop text-sm font-semibold ${state.ok ? "text-accent" : "text-warn-text"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
