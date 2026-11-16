import { describe, expect, it } from "vitest";
import { urlDoBanco } from "@/db/url";

const tx = "postgresql://postgres.abc:s3nh@aws-0-sa-east-1.pooler.supabase.com:6543/postgres";

describe("urlDoBanco", () => {
  it("troca o pooler de transação (6543) pelo de sessão (5432)", () => {
    expect(urlDoBanco(tx, undefined)).toBe(
      "postgresql://postgres.abc:s3nh@aws-0-sa-east-1.pooler.supabase.com:5432/postgres",
    );
  });
  it("respeita DB_POOLER_MODE=transaction", () => {
    expect(urlDoBanco(tx, "transaction")).toBe(tx);
  });
  it("não mexe em outros bancos", () => {
    const local = "postgres://postgres:postgres@127.0.0.1:5434/postgres";
    expect(urlDoBanco(local, undefined)).toBe(local);
    expect(urlDoBanco("lixo", undefined)).toBe("lixo");
  });
  it("preserva senha com caracteres especiais e parâmetros", () => {
    const u = "postgresql://postgres.abc:a%40b%23c@x.pooler.supabase.com:6543/postgres?sslmode=require";
    expect(urlDoBanco(u, undefined)).toBe(
      "postgresql://postgres.abc:a%40b%23c@x.pooler.supabase.com:5432/postgres?sslmode=require",
    );
  });
});
