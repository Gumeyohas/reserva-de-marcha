import { z } from "zod";

/** Regras da nova senha: 10+ caracteres, com letra e número; confirmação igual. */
export const novaSenhaInput = z
  .object({
    senha: z
      .string()
      .min(10, "Use pelo menos 10 caracteres")
      .max(72, "Use até 72 caracteres")
      .regex(/[A-Za-z]/, "Inclua pelo menos uma letra")
      .regex(/\d/, "Inclua pelo menos um número"),
    confirmacao: z.string(),
  })
  .refine((v) => v.senha === v.confirmacao, { message: "As senhas não conferem", path: ["confirmacao"] });

/** Aceita só caminhos internos para o redirecionamento depois do link do e-mail. */
export function caminhoSeguro(next: string | null | undefined, padrao = "/inicio"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return padrao;
  return next;
}
