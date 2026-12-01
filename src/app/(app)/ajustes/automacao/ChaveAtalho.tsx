"use client";

import { useActionState, useState } from "react";
import { novaChave, type EstadoChave } from "./actions";

/** Cria a chave do Atalho e mostra uma única vez, com botão de copiar. */
export function ChaveAtalho({ temChave, hint }: { temChave: boolean; hint: string | null }) {
  const [state, act, pending] = useActionState<EstadoChave>(async () => novaChave(), null);
  const [copiado, setCopiado] = useState(false);
  const chave = state?.chave;
  return (
    <div className="flex flex-col gap-3">
      {chave ? (
        <div className="pop flex flex-col gap-2 rounded-2xl bg-accent-soft/60 p-3">
          <span className="text-sm font-semibold">Sua chave (aparece só agora):</span>
          <code className="break-all rounded-xl bg-surface px-3 py-2 text-sm">Bearer {chave}</code>
          <button
            type="button"
            className="btn btn-primary w-fit"
            onClick={async () => {
              await navigator.clipboard.writeText(`Bearer ${chave}`);
              setCopiado(true);
            }}
          >
            {copiado ? "Copiado" : "Copiar para o Atalho"}
          </button>
          <span className="hint">Cole no cabeçalho Authorization do Atalho, já com o &quot;Bearer&quot; na frente.</span>
        </div>
      ) : (
        <p className="text-sm">{temChave ? `Chave ativa, terminada em …${hint}. Se perdeu, crie outra: a anterior para de funcionar.` : "Crie a chave que o Atalho usa para registrar suas compras."}</p>
      )}
      <form action={act}>
        <button disabled={pending} aria-busy={pending} className={`btn ${temChave || chave ? "" : "btn-primary"}`}>
          {temChave || chave ? "Criar nova chave" : "Criar chave"}
        </button>
      </form>
    </div>
  );
}
