"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { validarAnexo } from "@/lib/files";
import type { Sugestao } from "@/lib/merchant";
import { createSupabaseServer } from "@/lib/supabase/server";
import { firstError, formToObject, transactionInput } from "@/lib/validation";
import { BUCKET, caminhoAnexo, getAttachment, registerAttachment, removeAttachment } from "@/server/attachments";
import { DomainError } from "@/server/errors";
import { createTransaction, deleteTransaction, getTransaction, suggestCategory, updateTransaction } from "@/server/transactions";

export type FormState = { ok: boolean; message: string } | null;

function revalidar() {
  revalidatePath("/movimentacoes");
  revalidatePath("/inicio");
  revalidatePath("/contas");
}

export async function salvarLancamento(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = z.uuid().optional().safeParse(form.get("id") || undefined);
  if (!id.success) return { ok: false, message: "Lançamento inválido" };
  const parsed = transactionInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };

  let destinoId: string;
  try {
    if (id.data) {
      await updateTransaction(db, user.id, id.data, parsed.data);
      destinoId = id.data;
    } else {
      destinoId = (await createTransaction(db, user.id, parsed.data)).id;
    }
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
  revalidar();
  // Depois de criar, abre o lançamento para anexar comprovante se quiser
  if (!id.data && form.get("depois") === "anexar") redirect(`/movimentacoes/${destinoId}?novo=1`);
  const mes = parsed.data.date ? parsed.data.date.slice(0, 7) : "sem-data";
  redirect(`/movimentacoes?mes=${mes}`);
}

export async function excluirLancamento(form: FormData) {
  const user = await requireUser();
  const id = z.uuid().parse(form.get("id"));
  const t = await getTransaction(db, user.id, id);
  await deleteTransaction(db, user.id, id);
  revalidar();
  redirect(`/movimentacoes?mes=${t.date ? t.date.slice(0, 7) : "sem-data"}`);
}

/** Sugestão de categoria enquanto você digita a descrição. */
export async function sugerir(descricao: string): Promise<Sugestao | null> {
  const user = await requireUser();
  const d = z.string().trim().min(2).max(120).safeParse(descricao);
  if (!d.success) return null;
  return suggestCategory(db, user.id, d.data);
}

export async function anexar(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const txId = z.uuid().safeParse(form.get("transactionId"));
  const arquivo = form.get("arquivo");
  if (!txId.success) return { ok: false, message: "Lançamento inválido" };
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, message: "Escolha um arquivo" };

  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const v = validarAnexo(bytes, arquivo.name);
  if (!v.ok) return { ok: false, message: v.erro };

  try {
    await getTransaction(db, user.id, txId.data);
    const path = caminhoAnexo(user.id, txId.data, v.nome);
    const supabase = await createSupabaseServer();
    // Envio com a sessão do usuário: a política do bucket só aceita a pasta do próprio usuário
    const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: v.mime, upsert: false });
    if (error) {
      console.error("upload", error.message);
      return { ok: false, message: "Não foi possível enviar o arquivo" };
    }
    await registerAttachment(db, user.id, txId.data, { storagePath: path, fileName: v.nome, mimeType: v.mime, sizeBytes: bytes.byteLength });
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível anexar" };
  }
  revalidatePath(`/movimentacoes/${txId.data}`);
  revalidatePath("/movimentacoes");
  return { ok: true, message: "Comprovante anexado" };
}

/** Abre o comprovante por um link temporário (60 s); o arquivo nunca fica público. */
export async function abrirAnexo(form: FormData) {
  const user = await requireUser();
  const a = await getAttachment(db, user.id, z.uuid().parse(form.get("id")));
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.storagePath, 60);
  if (error || !data) throw new DomainError("Não foi possível abrir o anexo");
  redirect(data.signedUrl);
}

export async function excluirAnexo(form: FormData) {
  const user = await requireUser();
  const a = await removeAttachment(db, user.id, z.uuid().parse(form.get("id")));
  const supabase = await createSupabaseServer();
  await supabase.storage.from(BUCKET).remove([a.storagePath]);
  revalidatePath(`/movimentacoes/${a.transactionId}`);
  revalidatePath("/movimentacoes");
}
