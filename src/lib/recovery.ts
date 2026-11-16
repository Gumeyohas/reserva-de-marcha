/** Lê o fragmento (#…) que o Supabase acrescenta ao link de redefinição de senha. */
export type Fragmento =
  | { tipo: "sessao"; accessToken: string; refreshToken: string }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "vazio" };

export function lerFragmento(hash: string): Fragmento {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const erro = p.get("error_description") ?? p.get("error");
  if (erro) return { tipo: "erro", mensagem: erro.replace(/\+/g, " ") };
  const accessToken = p.get("access_token");
  const refreshToken = p.get("refresh_token");
  if (accessToken && refreshToken) return { tipo: "sessao", accessToken, refreshToken };
  return { tipo: "vazio" };
}

/** O fragmento é de um link de redefinição (ou de erro de link) e precisa ser tratado em /auth/recuperar. */
export function ehFragmentoDeRecuperacao(hash: string): boolean {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  return (p.get("type") === "recovery" && !!p.get("access_token")) || p.get("error_code") === "otp_expired" || !!p.get("error_description");
}
