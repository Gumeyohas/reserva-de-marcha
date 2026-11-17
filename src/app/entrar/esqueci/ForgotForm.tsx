"use client";

import { useActionState } from "react";
import { pedirRedefinicao } from "../actions";

export function ForgotForm() {
  const [msg, action, pending] = useActionState(pedirRedefinicao, null);
  const enviado = msg !== null && msg.startsWith("Se este e-mail");
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        E-mail de acesso
        <input name="email" type="email" autoComplete="email" required className="h-12 rounded-xl border border-line bg-surface px-4 text-base font-normal" />
      </label>
      {msg && (
        <p role="status" className={`rounded-xl px-4 py-3 text-sm font-semibold ${enviado ? "bg-accent-soft text-accent-strong" : "bg-warn-soft text-warn-text"}`}>
          {msg}
        </p>
      )}
      <button disabled={pending} aria-busy={pending} className="h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
        {pending ? "Enviando…" : enviado ? "Enviar de novo" : "Enviar link"}
      </button>
    </form>
  );
}
