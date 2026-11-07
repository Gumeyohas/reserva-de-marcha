import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { caminhoSeguro } from "@/lib/password";
import { createSupabaseServer } from "@/lib/supabase/server";

const TIPOS: EmailOtpType[] = ["recovery", "email", "signup", "magiclink", "invite", "email_change"];

/**
 * Destino do link enviado por e-mail. Aceita os dois formatos do Supabase:
 * - ?token_hash=…&type=recovery (template personalizado; funciona em qualquer aparelho)
 * - ?code=… (padrão PKCE; funciona no mesmo navegador em que o link foi pedido)
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = caminhoSeguro(url.searchParams.get("next"), "/redefinir-senha");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  const supabase = await createSupabaseServer();

  let ok = false;
  if (tokenHash && type && TIPOS.includes(type)) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }

  const destino = url.clone();
  destino.search = "";
  if (ok) {
    destino.pathname = next;
  } else {
    destino.pathname = "/entrar";
    destino.searchParams.set("erro", "link");
  }
  return NextResponse.redirect(destino);
}
