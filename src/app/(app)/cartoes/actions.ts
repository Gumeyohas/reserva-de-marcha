"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { faturaDaCompra } from "@/lib/card";
import { firstError, formToObject, installmentInput, settingsInput } from "@/lib/validation";
import { anteciparParcelas, corrigirPagasAntes, createInstallmentPlan, listCards, setNetIncome } from "@/server/cards";
import { parseBRL } from "@/lib/money";
import { DomainError } from "@/server/errors";

export type FormState = { ok: boolean; message: string } | null;

export async function criarParcelamento(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = installmentInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  try {
    await createInstallmentPlan(db, user.id, parsed.data);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível salvar. Tente de novo." };
  }
  revalidatePath("/cartoes");
  revalidatePath("/movimentacoes");
  revalidatePath("/inicio");
  const card = (await listCards(db, user.id)).find((c) => c.id === parsed.data.accountId);
  const fatura = parsed.data.primeiraFatura ?? (card ? faturaDaCompra(parsed.data.date, card.closingDay) : "");
  redirect(`/cartoes/${parsed.data.accountId}${fatura ? `?fatura=${fatura}` : ""}`);
}

export async function salvarRenda(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = settingsInput.safeParse(formToObject(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  await setNetIncome(db, user.id, parsed.data.netIncome);
  revalidatePath("/cartoes");
  revalidatePath("/ajustes");
  return { ok: true, message: "Renda salva" };
}

/** Antecipar as parcelas restantes de um parcelamento numa fatura (com desconto, se houver). */
export async function anteciparAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const planId = String(form.get("planId") ?? "");
  const fatura = String(form.get("fatura") ?? "");
  const bruto = String(form.get("desconto") ?? "").trim();
  const desconto = bruto ? parseBRL(bruto) : 0;
  if (desconto === null || desconto < 0) return { ok: false, message: "Desconto inválido" };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(fatura)) return { ok: false, message: "Escolha a fatura" };
  try {
    await anteciparParcelas(db, user.id, planId, fatura, desconto);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível antecipar. Tente de novo." };
  }
  for (const p of ["/cartoes", "/inicio", "/planejamento", "/orcamento"]) revalidatePath(p, p === "/cartoes" ? "layout" : "page");
  return { ok: true, message: "Parcelas antecipadas" };
}

/** Corrigir quantas parcelas já tinham sido pagas antes do app. */
export async function corrigirPagasAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const n = Number(String(form.get("pagasAntes") ?? "").trim());
  try {
    await corrigirPagasAntes(db, user.id, String(form.get("planId") ?? ""), n);
  } catch (err) {
    if (err instanceof DomainError) return { ok: false, message: err.message };
    console.error(err);
    return { ok: false, message: "Não foi possível corrigir. Tente de novo." };
  }
  for (const p of ["/cartoes", "/inicio", "/planejamento", "/orcamento", "/contas"]) revalidatePath(p, p === "/cartoes" ? "layout" : "page");
  return { ok: true, message: "Parcelas corrigidas" };
}
