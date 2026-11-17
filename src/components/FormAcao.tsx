"use client";

import { useActionState, type ReactNode } from "react";
import { avisar } from "./Avisos";

export type EstadoForm = { ok: boolean; message: string } | null;

/**
 * Formulário curto com uma ação do servidor: botão com giro enquanto salva
 * e aviso de resultado que entra de baixo.
 */
export function FormAcao({
  action,
  botao,
  children,
  primario = true,
  className = "",
  rotuloBotao,
}: {
  action: (prev: EstadoForm, form: FormData) => Promise<EstadoForm>;
  botao: string;
  children?: ReactNode;
  primario?: boolean;
  className?: string;
  rotuloBotao?: string;
}) {
  const [state, act, pending] = useActionState(async (prev: EstadoForm, form: FormData) => {
    const r = await action(prev, form);
    // Sucesso vira aviso no canto: o formulário pode sumir depois da ação (ex.: pedido mudou de etapa)
    if (r?.ok) avisar(r.message);
    return r;
  }, null);
  return (
    <form action={act} className={`flex flex-col gap-2 ${className}`}>
      <div className="flex flex-wrap items-end gap-2">
        {children}
        <button disabled={pending} aria-busy={pending} aria-label={rotuloBotao} className={`btn ${primario ? "btn-primary" : ""}`}>
          {botao}
        </button>
      </div>
      {state && !state.ok && (
        <p role="status" className="pop rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
          {state.message}
        </p>
      )}
    </form>
  );
}
