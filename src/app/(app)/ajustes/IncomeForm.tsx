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
        <input id="renda" name="netIncome" inputMode="decimal" defaultValue={valor} placeholder="Ex.: 3.800,00" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]" />
        <button disabled={pending} className="h-11 shrink-0 rounded-xl bg-accent px-4 text-sm font-bold text-white disabled:opacity-60 dark:text-ink">
          Salvar
        </button>
      </div>
      <p className="text-xs text-muted">Só o salário que cai na conta. Benefícios (VR, VT, auxílio-saúde) não entram. Usado no “% da renda comprometida”.</p>
      {state && (
        <p role="status" className={`text-sm font-semibold ${state.ok ? "text-accent" : "text-warn-text"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
