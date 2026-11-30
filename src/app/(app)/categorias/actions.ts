"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { categoryInput, firstError, formToObject } from "@/lib/validation";
import { createCategory, renameCategory, setCategoryArchived, setCategoryClass, setCategoryEssential } from "@/server/categories";
import { DomainError } from "@/server/errors";

export type FormState = { ok: boolean; message: string } | null;

async function run(fn: () => Promise<unknown>, okMessage: string): Promise<FormState> {
  try {
    await fn();
    revalidatePath("/categorias");
    return { ok: true, message: okMessage };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
}

export async function criarCategoria(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = categoryInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  return run(() => createCategory(db, user.id, parsed.data), "Categoria criada");
}

const idForm = z.object({ id: z.uuid() });

export async function renomearCategoria(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = idForm.extend({ name: z.string().trim().min(1, "Informe um nome").max(60) }).safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  return run(() => renameCategory(db, user.id, parsed.data.id, parsed.data.name), "Renomeada");
}

export async function alternarArquivada(form: FormData) {
  const user = await requireUser();
  const { id } = idForm.parse(formToObject(form));
  await setCategoryArchived(db, user.id, id, form.get("archived") === "true");
  revalidatePath("/categorias");
}

export async function alternarEssencial(form: FormData) {
  const user = await requireUser();
  const { id } = idForm.parse(formToObject(form));
  await setCategoryEssential(db, user.id, id, form.get("essential") === "true");
  revalidatePath("/categorias");
}

const CLASSES = ["obrigatorio", "essencial", "discricionario", "assinatura"] as const;

/** Classe da despesa (usada na verba de gastos livres e nos cenários). Vazio herda da categoria mãe. */
export async function definirClasse(form: FormData) {
  const user = await requireUser();
  const id = z.uuid().safeParse(form.get("id"));
  const v = String(form.get("classe") ?? "");
  if (!id.success) return;
  const classe = (CLASSES as readonly string[]).includes(v) ? (v as (typeof CLASSES)[number]) : null;
  await setCategoryClass(db, user.id, id.data, classe);
  revalidatePath("/categorias");
  revalidatePath("/planejamento");
  revalidatePath("/inicio");
}
