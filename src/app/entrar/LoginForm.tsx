"use client";

import { useActionState } from "react";
import { entrar } from "./actions";

export function LoginForm() {
  const [erro, action, pending] = useActionState(entrar, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        E-mail
        <input name="email" type="email" autoComplete="email" required className="h-12 rounded-xl border border-line bg-surface px-4 text-base font-normal" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Senha
        <input name="senha" type="password" autoComplete="current-password" required minLength={8} className="h-12 rounded-xl border border-line bg-surface px-4 text-base font-normal" />
      </label>
      {erro && (
        <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-text">
          {erro}
        </p>
      )}
      <button disabled={pending} aria-busy={pending} className="mt-2 h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
