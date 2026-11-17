"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { parseBRL } from "@/lib/money";
import { createReimbursement, deleteReimbursement, markDenied, markReceived, markSent, undoReceived } from "@/server/benefits";
import { DomainError } from "@/server/errors";

const data = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data");
const id = z.uuid();

function valor(v: FormDataEntryValue | null, obrigatorio: boolean): number | null {
  const s = String(v ?? "").trim();
  if (!s) {
    if (obrigatorio) throw new DomainError("Informe o valor");
    return null;
  }
  const c = parseBRL(s);
  if (c === null || c <= 0) throw new DomainError("Valor inválido");
  return c;
}

async function executar(fn: (userId: string) => Promise<void>, ok: string): Promise<EstadoForm> {
  const user = await requireUser();
  try {
    await fn(user.id);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    if (err instanceof z.ZodError) return { ok: false, message: err.issues[0]?.message ?? "Dados inválidos" };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
  for (const p of ["/beneficios", "/inicio", "/movimentacoes", "/orcamento"]) revalidatePath(p);
  return { ok: true, message: ok };
}

export async function pedirReembolso(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(async (u) => {
    const envio = String(f.get("sentDate") ?? "").trim();
    await createReimbursement(db, u, {
      expenseId: id.parse(f.get("expenseId")),
      eligibleCents: valor(f.get("eligible"), false),
      sentDate: envio ? data.parse(envio) : null,
    });
    revalidatePath(`/movimentacoes/${String(f.get("expenseId"))}`);
  }, "Pedido de reembolso criado");
}

export async function marcarEnviado(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => markSent(db, u, id.parse(f.get("id")), data.parse(f.get("sentDate"))), "Marcado como enviado ao RH");
}

export async function marcarRecebido(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(async (u) => {
    await markReceived(db, u, id.parse(f.get("id")), {
      amountCents: valor(f.get("amount"), true)!,
      date: data.parse(f.get("date")),
      accountId: id.parse(f.get("accountId")),
    });
  }, "Reembolso recebido: a despesa foi compensada");
}

export async function marcarNegado(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => markDenied(db, u, id.parse(f.get("id"))), "Marcado como negado");
}

export async function desfazerRecebido(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => undoReceived(db, u, id.parse(f.get("id"))), "Recebimento desfeito");
}

export async function excluirPedido(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => deleteReimbursement(db, u, id.parse(f.get("id"))), "Pedido excluído");
}
