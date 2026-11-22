import { z } from "zod";
import { accountType, categoryKind, institutionKind, paymentMethod, transactionKind, transactionStatus } from "@/db/schema";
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

/** Editar conta: nome, saldo de hoje (o app recalcula o saldo inicial) e dados do cartão. */
export const accountUpdateInput = z.object({
  id: z.uuid(),
  name,
  balance: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const cents = parseBRL(v);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Saldo: valor inválido" });
        return z.NEVER;
      }
      return cents;
    })
    .prefault(""),
  creditLimit: optionalMoney("Limite").prefault(""),
  closingDay: day.prefault(""),
  dueDay: day.prefault(""),
});

export type AccountInput = z.infer<typeof accountInput>;
export type AccountUpdateInput = z.infer<typeof accountUpdateInput>;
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

// ---------------------------------------------------------------- Movimentações

const optionalUuid = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.uuid().nullable())
  .prefault("");

const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")])
  .transform((v) => v === "on" || v === "true")
  .prefault("");

export const transactionInput = z
  .object({
    kind: z.enum(transactionKind.enumValues),
    accountId: z.uuid("Escolha a conta"),
    toAccountId: optionalUuid,
    amount: z
      .string()
      .trim()
      .transform((v, ctx) => {
        const cents = parseBRL(v);
        if (cents === null || cents <= 0) {
          ctx.addIssue({ code: "custom", message: "Informe um valor maior que zero" });
          return z.NEVER;
        }
        return cents;
      }),
    date: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Data inválida")
      .transform((v) => (v === "" ? null : v))
      .prefault(""),
    description: z.string().trim().min(1, "Descreva o lançamento").max(120, "Use até 120 caracteres"),
    categoryId: optionalUuid,
    paymentMethod: z
      .union([z.enum(paymentMethod.enumValues), z.literal("")])
      .transform((v) => (v === "" ? null : v))
      .prefault(""),
    status: z.enum(transactionStatus.enumValues).prefault("pago"),
    aConfirmar: checkbox,
    recurring: checkbox,
    notes: z
      .string()
      .trim()
      .max(500, "Observação muito longa")
      .transform((v) => (v === "" ? null : v))
      .prefault(""),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "transferencia") {
      if (!v.toAccountId) ctx.addIssue({ code: "custom", message: "Escolha a conta de destino" });
      else if (v.toAccountId === v.accountId) ctx.addIssue({ code: "custom", message: "Origem e destino precisam ser contas diferentes" });
      if (v.categoryId) ctx.addIssue({ code: "custom", message: "Transferência não tem categoria (não é gasto)" });
    } else if (v.toAccountId) {
      ctx.addIssue({ code: "custom", message: "Conta de destino é só para transferência" });
    }
    if (v.status === "pago" && v.date === null && !v.aConfirmar) {
      ctx.addIssue({ code: "custom", message: "Informe a data, ou marque como \"a confirmar\" se não souber" });
    }
  });

export type TransactionInput = z.infer<typeof transactionInput>;

// ---------------------------------------------------------------- Parcelamentos e preferências

const mesRef = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês da 1ª parcela inválido");

export const installmentInput = z
  .object({
    accountId: z.uuid("Escolha o cartão"),
    description: z.string().trim().min(1, "Descreva a compra").max(120, "Use até 120 caracteres"),
    modo: z.enum(["total", "parcela"]).prefault("total"),
    valor: z
      .string()
      .trim()
      .transform((v, ctx) => {
        const cents = parseBRL(v);
        if (cents === null || cents <= 0) {
          ctx.addIssue({ code: "custom", message: "Informe um valor maior que zero" });
          return z.NEVER;
        }
        return cents;
      }),
    parcelas: z.coerce.number().int("Número de parcelas inválido").min(2, "Mínimo de 2 parcelas").max(48, "Máximo de 48 parcelas"),
    date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da compra"),
    primeiraFatura: mesRef.or(z.literal("").transform(() => null)).prefault(""),
    pagasAntes: z.coerce.number().int().min(0, "Parcelas pagas inválidas").prefault("0"),
    categoryId: z
      .string()
      .trim()
      .transform((v) => (v === "" ? null : v))
      .pipe(z.uuid().nullable())
      .prefault(""),
  })
  .superRefine((v, ctx) => {
    if (v.pagasAntes >= v.parcelas) ctx.addIssue({ code: "custom", message: "Parcelas já pagas precisam ser menos que o total" });
  })
  .transform((v) => ({ ...v, totalCents: v.modo === "parcela" ? v.valor * v.parcelas : v.valor }));

export type InstallmentInput = z.infer<typeof installmentInput>;

export const settingsInput = z.object({
  netIncome: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const cents = parseBRL(v);
      if (cents === null || cents < 0) {
        ctx.addIssue({ code: "custom", message: "Renda inválida" });
        return z.NEVER;
      }
      return cents;
    }),
});
