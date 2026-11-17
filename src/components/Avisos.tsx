"use client";

import { useEffect, useState } from "react";

const EVENTO = "marcha:aviso";

/** Mostra um aviso curto no canto da tela (some sozinho em 3 s). */
export function avisar(mensagem: string, ok = true) {
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: { mensagem, ok } }));
}

/** Área dos avisos. Fica no layout, então o aviso sobrevive mesmo se o formulário sumir da tela. */
export function Avisos() {
  const [aviso, setAviso] = useState<{ mensagem: string; ok: boolean; id: number } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    function ouvir(e: Event) {
      const d = (e as CustomEvent<{ mensagem: string; ok: boolean }>).detail;
      setAviso({ ...d, id: Date.now() });
      clearTimeout(t);
      t = setTimeout(() => setAviso(null), 3000);
    }
    window.addEventListener(EVENTO, ouvir);
    return () => {
      window.removeEventListener(EVENTO, ouvir);
      clearTimeout(t);
    };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:justify-end lg:px-8">
      {aviso && (
        <p key={aviso.id} role="status" className={`pop pointer-events-auto rounded-2xl px-4 py-3 text-sm font-bold shadow-lg ${aviso.ok ? "bg-hero text-hero-text" : "bg-warn-soft text-warn-text"}`}>
          {aviso.mensagem}
        </p>
      )}
    </div>
  );
}
