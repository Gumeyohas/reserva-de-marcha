"use client";

import { useActionState } from "react";
import { criarCategoria, renomearCategoria, type FormState } from "./actions";

const input = "h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]";

function Feedback({ state }: { state: FormState }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
      {state.message}
    </p>
  );
}

export function NewCategoryForm({ parents }: { parents: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(criarCategoria, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[13px] font-semibold">
        Nome
        <input name="name" required maxLength={60} className={input} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          Dentro de
          <select name="parentId" className={input} defaultValue="">
            <option value="">Nenhuma (principal)</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          Tipo
          <select name="kind" className={input} defaultValue="despesa">
            <option value="despesa">Despesa</option>
            <option value="receita">Receita</option>
            <option value="investimento">Investimento</option>
          </select>
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="essential" className="h-5 w-5 accent-[var(--accent)]" />
        Essencial (entra no cálculo da reserva de emergência)
      </label>
      <Feedback state={state} />
      <button disabled={pending} aria-busy={pending} className="h-11 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
        Adicionar categoria
      </button>
    </form>
  );
}

export function RenameForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(renomearCategoria, null);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`ren-${id}`}>
          Novo nome
        </label>
        <input id={`ren-${id}`} name="name" defaultValue={name} required maxLength={60} className={input} />
        <button disabled={pending} aria-busy={pending} className="h-11 shrink-0 rounded-xl border border-line px-3 text-sm font-bold">
          Salvar
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}
