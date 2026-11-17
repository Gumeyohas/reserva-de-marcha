"use client";

import { useActionState } from "react";
import { salvarNome } from "./actions";

export function NameForm({ name }: { name: string | null }) {
  const [state, action, pending] = useActionState(salvarNome, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor="nome" className="text-[13px] font-semibold">
        Como quer ser chamado
      </label>
      <div className="flex gap-2">
        <input
          id="nome"
          name="name"
          defaultValue={name ?? ""}
          required
          maxLength={40}
          autoComplete="given-name"
          placeholder="Seu nome"
          className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px]"
        />
        <button disabled={pending} aria-busy={pending} className="h-11 shrink-0 rounded-xl bg-accent px-4 text-sm font-bold text-white disabled:opacity-60 dark:text-ink">
          Salvar
        </button>
      </div>
      {state && (
        <p role="status" className={`text-sm font-semibold ${state.ok ? "text-accent" : "text-warn-text"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
