"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";

export type FormState = { ok: boolean; message: string } | null;

const nomeInput = z.object({
  name: z.string().trim().min(1, "Informe um nome").max(40, "Use até 40 caracteres"),
});

export async function salvarNome(_prev: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const parsed = nomeInput.safeParse({ name: form.get("name") ?? "" });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Nome inválido" };
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.updateUser({ data: { name: parsed.data.name } });
  if (error) return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  // O nome vai dentro do token: renova a sessão para ele aparecer já
  await supabase.auth.refreshSession();
  revalidatePath("/", "layout");
  return { ok: true, message: "Nome salvo" };
}

export async function definirTema(form: FormData) {
  await requireUser();
  const tema = form.get("tema");
  const jar = await cookies();
  if (tema === "claro" || tema === "escuro") {
    jar.set("tema", tema, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: true, httpOnly: true });
  } else {
    jar.delete("tema");
  }
  revalidatePath("/", "layout");
}
