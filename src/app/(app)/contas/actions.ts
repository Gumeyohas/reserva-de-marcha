"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { accountInput, accountUpdateInput, firstError, formToObject, institutionInput } from "@/lib/validation";
import { createAccount, setAccountArchived, updateAccount } from "@/server/accounts";
import { DomainError } from "@/server/errors";
import { createInstitution } from "@/server/institutions";

export type FormState = { ok: boolean; message: string } | null;

async function run(fn: () => Promise<unknown>, okMessage: string): Promise<FormState> {
  try {
    await fn();
    revalidatePath("/contas");
    revalidatePath("/inicio");
    return { ok: true, message: okMessage };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
}

export async function criarConta(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = accountInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  return run(() => createAccount(db, user.id, parsed.data), "Conta criada");
}

export async function criarInstituicao(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = institutionInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  return run(() => createInstitution(db, user.id, parsed.data), "Instituição criada");
}

export async function arquivarConta(form: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(form.get("id"));
  const archived = form.get("archived") === "true";
  await setAccountArchived(db, user.id, id, archived);
  revalidatePath("/contas");
  revalidatePath("/inicio");
}

export async function editarConta(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = accountUpdateInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const r = await run(() => updateAccount(db, user.id, parsed.data), "Conta atualizada");
  if (r?.ok) {
    revalidatePath("/beneficios");
    revalidatePath("/orcamento");
  }
  return r;
}
