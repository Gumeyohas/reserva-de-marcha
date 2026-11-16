"use client";

import { useEffect } from "react";
import { ehFragmentoDeRecuperacao } from "@/lib/recovery";

/**
 * Se o Supabase mandou o link de redefinição para a Site URL (endereço fora da lista permitida),
 * a sessão chega aqui no fragmento: repassa para /auth/recuperar.
 */
export function RecoveryHashRedirect() {
  useEffect(() => {
    if (ehFragmentoDeRecuperacao(window.location.hash)) window.location.replace(`/auth/recuperar${window.location.hash}`);
  }, []);
  return null;
}
