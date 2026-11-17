"use client";

import { useActionState } from "react";
import { salvarNovaSenha } from "../entrar/actions";

const input = "h-12 rounded-xl border border-line bg-surface px-4 text-base font-normal";

export function NewPasswordForm() {
  const [erro, action, pending] = useActionState(salvarNovaSenha, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Nova senha
        <input name="senha" type="password" autoComplete="new-password" required minLength={10} maxLength={72} className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Repita a nova senha
        <input name="confirmacao" type="password" autoComplete="new-password" required minLength={10} maxLength={72} className={input} />
      </label>
      <p className="text-xs text-muted">Pelo menos 10 caracteres, com letras e números.</p>
      {erro && (
        <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-text">
          {erro}
        </p>
      )}
      <button disabled={pending} aria-busy={pending} className="h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
        {pending ? "Salvando…" : "Salvar nova senha"}
      </button>
    </form>
  );
}
