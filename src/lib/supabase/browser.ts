import { createBrowserClient } from "@supabase/ssr";

/** Cliente do navegador: grava a sessão nos mesmos cookies que o servidor lê. */
export function createSupabaseBrowser() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
