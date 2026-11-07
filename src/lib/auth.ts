import "server-only";
import { redirect } from "next/navigation";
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

/** Usuário autenticado e autorizado, ou redireciona para o login. Use em toda página e ação protegida. */
export async function requireUser(): Promise<AppUser> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || !isAllowedEmail(data.user.email)) redirect("/entrar");
  const raw = data.user.user_metadata?.name;
  const name = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 40) : null;
  return { id: data.user.id, email: data.user.email!, name };
}
