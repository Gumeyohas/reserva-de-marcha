"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { lerFragmento } from "@/lib/recovery";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

const TRADUCAO: Record<string, string> = {
  "Email link is invalid or has expired": "O link é inválido, já foi usado ou expirou.",
};

/** Recebe o link do e-mail, grava a sessão nos cookies e leva para a tela de nova senha. */
export function RecoveryClient() {
  const [estado, setEstado] = useState<{ tipo: "carregando" } | { tipo: "erro"; mensagem: string }>({ tipo: "carregando" });

  useEffect(() => {
    const f = lerFragmento(window.location.hash);
    // Tira os tokens da barra de endereço e do histórico
    window.history.replaceState(null, "", window.location.pathname);
    if (f.tipo !== "sessao") {
      const msg = f.tipo === "erro" ? (TRADUCAO[f.mensagem] ?? f.mensagem) : "Este endereço não tem um link de redefinição válido.";
      queueMicrotask(() => setEstado({ tipo: "erro", mensagem: msg }));
      return;
    }
    createSupabaseBrowser()
      .auth.setSession({ access_token: f.accessToken, refresh_token: f.refreshToken })
      .then(({ error }) => {
        if (error) setEstado({ tipo: "erro", mensagem: "O link é inválido, já foi usado ou expirou." });
        else window.location.replace("/redefinir-senha");
      });
  }, []);

  if (estado.tipo === "carregando") {
    return (
      <p role="status" className="text-sm text-muted">
        Validando o link…
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-text">
        {estado.mensagem}
      </p>
      <Link href="/entrar/esqueci" className="flex h-12 items-center justify-center rounded-xl bg-accent font-bold text-white dark:text-ink">
        Pedir um novo link
      </Link>
      <p className="text-xs text-muted">Cada link funciona uma vez e vale por 1 hora. Use sempre o e-mail mais recente.</p>
    </div>
  );
}
