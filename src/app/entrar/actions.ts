"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isAllowedEmail } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";

const loginInput = z.object({
  email: z.email("E-mail inválido"),
  senha: z.string().min(8, "Senha muito curta"),
});

export async function entrar(_prev: string | null, form: FormData): Promise<string | null> {
  const parsed = loginInput.safeParse({ email: form.get("email"), senha: form.get("senha") });
  // Mensagem única para não revelar qual campo falhou nem se o e-mail existe
  const generic = "E-mail ou senha incorretos";
  if (!parsed.success) return generic;
  if (!isAllowedEmail(parsed.data.email)) return generic;

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.senha });
  if (error) return generic;
  redirect("/inicio");
}

export async function sair() {
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
  redirect("/entrar");
}
