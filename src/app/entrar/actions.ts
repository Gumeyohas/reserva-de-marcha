"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isAllowedEmail } from "@/lib/auth";
import { novaSenhaInput } from "@/lib/password";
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

const MSG_ENVIO =
  "Se este e-mail tiver acesso ao app, você vai receber um link para criar uma nova senha. Confira também o spam.";

/** Pede o e-mail de redefinição. A resposta é sempre a mesma, para não revelar quais e-mails existem. */
export async function pedirRedefinicao(_prev: string | null, form: FormData): Promise<string | null> {
  const email = z.email().safeParse(form.get("email"));
  if (!email.success) return "Informe um e-mail válido";
  if (!isAllowedEmail(email.data)) return MSG_ENVIO;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? `${proto}://${host}`;
  // Fluxo "implícito": o link do e-mail traz a sessão no endereço (#access_token…), então funciona
  // em qualquer navegador — inclusive quando o Outlook/Gmail abre o link no próprio navegador deles.
  // (O fluxo PKCE padrão só funciona no mesmo navegador em que o reset foi pedido.)
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // O Supabase só aceita redirecionar para endereços da lista de URLs permitidas do projeto;
  // se não estiver lá, ele usa a Site URL e a tela de login repassa a sessão (ver RecoveryHashRedirect).
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: `${base}/auth/recuperar` });
  if (error) console.error("resetPasswordForEmail", error.status, error.code);
  return MSG_ENVIO;
}

export async function salvarNovaSenha(_prev: string | null, form: FormData): Promise<string | null> {
  const parsed = novaSenhaInput.safeParse({ senha: form.get("senha"), confirmacao: form.get("confirmacao") });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Senha inválida";
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !isAllowedEmail(data.user.email)) return "Seu link expirou. Peça um novo em \"Esqueci minha senha\".";
  const { error } = await supabase.auth.updateUser({ password: parsed.data.senha });
  if (error) {
    if (error.code === "same_password") return "A nova senha precisa ser diferente da anterior";
    if (error.code === "weak_password") return "Senha fraca ou já vazada em outros sites. Escolha outra.";
    return "Não foi possível salvar. Tente de novo.";
  }
  redirect("/inicio?senha=ok");
}

export async function sair() {
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
  redirect("/entrar");
}
