"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { db } from "@/db/client";
import { parseBRL } from "@/lib/money";
import { setSettings } from "@/server/settings";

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

const CAMPOS = {
  healthAllowance: { coluna: "healthAllowanceCents", nome: "Limite do auxílio-saúde" },
  savingsGoal: { coluna: "savingsGoalCents", nome: "Meta de poupança" },
} as const;

/** Salva um valor em reais das preferências (limite do auxílio-saúde, meta de poupança). */
export async function salvarValor(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const campo = String(form.get("campo") ?? "") as keyof typeof CAMPOS;
  const c = CAMPOS[campo];
  if (!c) return { ok: false, message: "Campo inválido" };
  const bruto = String(form.get("valor") ?? "").trim();
  const cents = bruto === "" ? null : parseBRL(bruto);
  if (bruto !== "" && (cents === null || cents < 0)) return { ok: false, message: `${c.nome}: valor inválido` };
  await setSettings(db, user.id, { [c.coluna]: cents });
  revalidatePath("/ajustes");
  revalidatePath("/orcamento");
  revalidatePath("/beneficios");
  return { ok: true, message: `${c.nome} salvo` };
}
