"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { MAX_ANEXO_BYTES } from "@/lib/files";
import { DomainError } from "@/server/errors";
import { confirmacaoInput, confirmarImportacao, desfazerImportacao, lerArquivo, prepararRevisao, type Revisao } from "@/server/imports";

export type ResultadoAnalise = { ok: true; revisao: Revisao; fileName: string } | { ok: false; erro: string };

export async function analisarArquivo(form: FormData): Promise<ResultadoAnalise> {
  const user = await requireUser();
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, erro: "Escolha um arquivo" };
  if (arquivo.size > MAX_ANEXO_BYTES) return { ok: false, erro: "Arquivo maior que 4 MB" };
  const conta = z.uuid().safeParse(form.get("accountId"));
  try {
    const lido = await lerArquivo(new Uint8Array(await arquivo.arrayBuffer()));
    const revisao = await prepararRevisao(db, user.id, lido, conta.success ? conta.data : null);
    return { ok: true, revisao, fileName: arquivo.name.slice(0, 120) };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, erro: err.message };
    console.error("importar", err);
    return { ok: false, erro: "Não consegui ler este arquivo. Se for um PDF de banco, tente exportar em OFX ou CSV." };
  }
}

export type ResultadoImportacao =
  | { ok: true; importados: number; parcelamentos: number; repetidos: number; ajusteSaldoCents: number | null }
  | { ok: false; erro: string };

export async function importar(payload: unknown): Promise<ResultadoImportacao> {
  const user = await requireUser();
  const p = confirmacaoInput.safeParse(payload);
  if (!p.success) return { ok: false, erro: "Dados da importação inválidos. Recarregue o arquivo." };
  try {
    const r = await confirmarImportacao(db, user.id, p.data);
    for (const path of ["/movimentacoes", "/inicio", "/contas", "/cartoes", "/importar"]) revalidatePath(path);
    return { ok: true, ...r };
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, erro: err.message };
    console.error("importar", err);
    return { ok: false, erro: "Não foi possível importar. Nada foi gravado." };
  }
}

export async function desfazer(form: FormData) {
  const user = await requireUser();
  await desfazerImportacao(db, user.id, z.uuid().parse(form.get("id")));
  for (const path of ["/movimentacoes", "/inicio", "/contas", "/cartoes", "/importar"]) revalidatePath(path);
}
