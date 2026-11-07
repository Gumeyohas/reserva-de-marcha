import { describe, expect, it } from "vitest";
import { caminhoSeguro, novaSenhaInput } from "@/lib/password";

describe("nova senha", () => {
  it("exige 10+ caracteres com letra e número, e confirmação igual", () => {
    expect(novaSenhaInput.safeParse({ senha: "curta1", confirmacao: "curta1" }).success).toBe(false);
    expect(novaSenhaInput.safeParse({ senha: "somenteletras", confirmacao: "somenteletras" }).success).toBe(false);
    expect(novaSenhaInput.safeParse({ senha: "1234567890", confirmacao: "1234567890" }).success).toBe(false);
    expect(novaSenhaInput.safeParse({ senha: "relogio2026x", confirmacao: "relogio2026y" }).success).toBe(false);
    expect(novaSenhaInput.safeParse({ senha: "relogio2026x", confirmacao: "relogio2026x" }).success).toBe(true);
  });
});

describe("redirecionamento seguro", () => {
  it("aceita só caminhos internos", () => {
    expect(caminhoSeguro("/redefinir-senha")).toBe("/redefinir-senha");
    expect(caminhoSeguro("https://site-malicioso.com")).toBe("/inicio");
    expect(caminhoSeguro("//site-malicioso.com")).toBe("/inicio");
    expect(caminhoSeguro("/\\site-malicioso.com")).toBe("/inicio");
    expect(caminhoSeguro(null, "/x")).toBe("/x");
  });
});
