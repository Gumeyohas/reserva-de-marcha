import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServer } from "./supabase/server";

export function isAllowedEmail(email: string | null | undefined): boolean {
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  // Sem ALLOWED_EMAIL configurado, ninguém entra (falha fechada)
  return !!allowed && !!email && email.trim().toLowerCase() === allowed;
}

export interface AppUser {
  id: string;
  email: string;
  /** Nome de exibição, guardado nos metadados do usuário no Supabase Auth. */
  name: string | null;
}

/**
 * Usuário autenticado e autorizado, ou redireciona para o login. Use em toda página e ação protegida.
 * Memorizado por requisição (layout, página e componentes não repetem a verificação) e validado pela
 * assinatura do token, sem uma ida ao servidor de Auth a cada navegação.
 */
export const requireUser = cache(async (): Promise<AppUser> => {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  const c = data?.claims;
  const email = typeof c?.email === "string" ? c.email : null;
  if (error || !c?.sub || !isAllowedEmail(email)) redirect("/entrar");
  const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
  const raw = meta.name;
  const name = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 40) : null;
  return { id: c.sub, email: email!, name };
});
