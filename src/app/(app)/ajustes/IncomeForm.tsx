"use client";

import { useActionState } from "react";
import { salvarRenda } from "../cartoes/actions";

export function IncomeForm({ valor }: { valor: string }) {
  const [state, action, pending] = useActionState(salvarRenda, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="renda" className="text-[13px] font-semibold">
        Renda líquida mensal
      </label>
      <div className="flex gap-2">
        <input id="renda" name="netIncome" inputMode="decimal" defaultValue={valor} placeholder="Ex.: 4.500,00" className="input" />
        <button disabled={pending} aria-busy={pending} className="btn btn-primary shrink-0">
          Salvar
        </button>
      </div>
      <p className="hint">Só o salário que cai na conta. Benefícios (VR, VT, auxílio-saúde) não entram. Usado no “% da renda comprometida”.</p>
      {state && (
        <p role="status" className={`pop text-sm font-semibold ${state.ok ? "text-accent" : "text-warn-text"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
