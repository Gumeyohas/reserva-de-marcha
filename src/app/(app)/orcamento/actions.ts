"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { parseBRL } from "@/lib/money";
import { setBudget } from "@/server/budget";
import { DomainError } from "@/server/errors";

/** Define (ou remove, com valor vazio ou zero) o limite mensal de uma categoria. */
export async function salvarLimite(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  const user = await requireUser();
  const id = z.uuid().safeParse(f.get("categoryId"));
  if (!id.success) return { ok: false, message: "Categoria inválida" };
  const bruto = String(f.get("limite") ?? "").trim();
  const cents = bruto === "" ? null : parseBRL(bruto);
  if (bruto !== "" && (cents === null || cents < 0)) return { ok: false, message: "Limite inválido" };
  try {
    await setBudget(db, user.id, id.data, cents);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
  revalidatePath("/orcamento");
  revalidatePath("/inicio");
  return { ok: true, message: cents ? "Limite salvo" : "Limite removido" };
}
