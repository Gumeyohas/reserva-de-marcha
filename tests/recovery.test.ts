import { describe, expect, it } from "vitest";
import { ehFragmentoDeRecuperacao, lerFragmento } from "@/lib/recovery";

describe("link de redefinição", () => {
  it("lê a sessão do fragmento", () => {
    expect(lerFragmento("#access_token=a.b.c&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery")).toEqual({ tipo: "sessao", accessToken: "a.b.c", refreshToken: "r1" });
  });
  it("lê o erro de link expirado", () => {
    expect(lerFragmento("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toEqual({ tipo: "erro", mensagem: "Email link is invalid or has expired" });
    expect(lerFragmento("")).toEqual({ tipo: "vazio" });
  });
  it("só desvia do login quando é link de redefinição", () => {
    expect(ehFragmentoDeRecuperacao("#access_token=x&refresh_token=y&type=recovery")).toBe(true);
    expect(ehFragmentoDeRecuperacao("#error=access_denied&error_code=otp_expired&error_description=x")).toBe(true);
    expect(ehFragmentoDeRecuperacao("#secao")).toBe(false);
    expect(ehFragmentoDeRecuperacao("#access_token=x&type=signup")).toBe(false);
  });
});
