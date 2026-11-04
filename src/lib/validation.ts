import { z } from "zod";
import { accountType, categoryKind, institutionKind } from "@/db/schema";
import { parseBRL } from "./money";

const name = z.string().trim().min(1, "Informe um nome").max(60, "Use até 60 caracteres");

const money = (label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return 0;
      const cents = parseBRL(v);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: `${label}: valor inválido` });
        return z.NEVER;
      }
      return cents;
    });

const optionalMoney = (label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const cents = parseBRL(v);
      if (cents === null || cents < 0) {
        ctx.addIssue({ code: "custom", message: `${label}: valor inválido` });
        return z.NEVER;
      }
      return cents;
    });

const day = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 31) {
      ctx.addIssue({ code: "custom", message: "Dia deve estar entre 1 e 31" });
      return z.NEVER;
    }
    return n;
  });

export const institutionInput = z.object({
  name,
  kind: z.enum(institutionKind.enumValues),
});

export const accountInput = z
  .object({
    name,
    institutionId: z.uuid("Escolha a instituição"),
    type: z.enum(accountType.enumValues),
    openingBalance: money("Saldo inicial").prefault(""),
    openingDate: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Data inválida")
      .transform((v) => (v === "" ? null : v))
      .prefault(""),
    creditLimit: optionalMoney("Limite").prefault(""),
    closingDay: day.prefault(""),
    dueDay: day.prefault(""),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "cartao_credito") {
      if (v.creditLimit !== null || v.closingDay !== null || v.dueDay !== null) {
        ctx.addIssue({ code: "custom", message: "Limite, fechamento e vencimento são só para cartão" });
      }
    } else if (v.closingDay === null || v.dueDay === null) {
      ctx.addIssue({ code: "custom", message: "Cartão precisa de dia de fechamento e de vencimento" });
    }
  });

export const categoryInput = z.object({
  name,
  kind: z.enum(categoryKind.enumValues).default("despesa"),
  parentId: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.uuid().nullable())
    .prefault(""),
  essential: z
    .union([z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")])
    .transform((v) => v === "on" || v === "true")
    .prefault(""),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Cor inválida")
    .default("#5A6470"),
});

export type AccountInput = z.infer<typeof accountInput>;
export type CategoryInput = z.infer<typeof categoryInput>;
export type InstitutionInput = z.infer<typeof institutionInput>;

/** Converte FormData em objeto simples de strings para validar com Zod. */
export function formToObject(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

export function firstError(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Dados inválidos";
}
