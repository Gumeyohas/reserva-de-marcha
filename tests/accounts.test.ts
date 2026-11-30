import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { summarizeBalances } from "@/lib/accounts";
import { accountInput } from "@/lib/validation";
import { createAccount, getBalanceSummary, listAccounts, setAccountArchived } from "@/server/accounts";
import { DomainError } from "@/server/errors";
import { listInstitutions } from "@/server/institutions";
import { seedUser } from "@/db/seed";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

describe("summarizeBalances", () => {
  it("benefícios e cartão nunca entram no dinheiro livre", () => {
    const s = summarizeBalances([
      { type: "corrente", balanceCents: 300000 },
      { type: "salario", balanceCents: 5000 },
      { type: "poupanca", balanceCents: 10000 },
      { type: "vale_refeicao", balanceCents: 64027 },
      { type: "vale_transporte", balanceCents: 21000 },
      { type: "auxilio_saude", balanceCents: 0 },
      { type: "cartao_credito", balanceCents: -112040 },
      { type: "investimento", balanceCents: 500000 },
      { type: "corrente", balanceCents: 99999, archived: true },
    ]);
    expect(s.livreCents).toBe(315000);
    expect(s.beneficiosCents).toEqual({ vale_refeicao: 64027, vale_transporte: 21000, auxilio_saude: 0 });
    expect(s.cartaoDevedorCents).toBe(112040);
    expect(s.investidoCents).toBe(500000);
  });
});

describe("validação de conta", () => {
  const inst = "11111111-1111-4111-8111-111111111111";
  it("cartão exige fechamento e vencimento", () => {
    const r = accountInput.safeParse({ name: "Cartão", institutionId: inst, type: "cartao_credito" });
    expect(r.success).toBe(false);
  });
  it("conta comum não aceita limite", () => {
    const r = accountInput.safeParse({ name: "Corrente", institutionId: inst, type: "corrente", creditLimit: "1000" });
    expect(r.success).toBe(false);
  });
  it("converte valores em centavos", () => {
    const r = accountInput.parse({
      name: "Cartão",
      institutionId: inst,
      type: "cartao_credito",
      creditLimit: "10.000,00",
      closingDay: "28",
      dueDay: "5",
    });
    expect(r.creditLimit).toBe(1000000);
    expect(r.openingBalance).toBe(0);
  });
});

describe("repositório de contas", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let instA: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, USER_A);
    await seedUser(ctx.db, USER_B);
    instA = (await listInstitutions(ctx.db, USER_A))[0]!.id;
  });
  afterAll(() => ctx.close());

  it("cria conta e calcula o resumo só com dinheiro livre", async () => {
    await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Corrente", institutionId: instA, type: "corrente", openingBalance: "1.000,00" }));
    await createAccount(ctx.db, USER_A, accountInput.parse({ name: "VR", institutionId: instA, type: "vale_refeicao", openingBalance: "640,27" }));
    const s = await getBalanceSummary(ctx.db, USER_A);
    expect(s.livreCents).toBe(100000);
    expect(s.beneficiosCents.vale_refeicao).toBe(64027);
  });

  it("impede nome duplicado", async () => {
    await expect(
      createAccount(ctx.db, USER_A, accountInput.parse({ name: "Corrente", institutionId: instA, type: "corrente" })),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("não deixa usar instituição de outro usuário", async () => {
    await expect(
      createAccount(ctx.db, USER_B, accountInput.parse({ name: "Invasora", institutionId: instA, type: "corrente" })),
    ).rejects.toThrow("Instituição não encontrada");
  });

  it("isola os dados por usuário", async () => {
    expect(await listAccounts(ctx.db, USER_B)).toHaveLength(0);
  });

  it("não arquiva conta de outro usuário", async () => {
    const [acc] = await listAccounts(ctx.db, USER_A);
    await expect(setAccountArchived(ctx.db, USER_B, acc!.id, true)).rejects.toBeInstanceOf(DomainError);
  });

  it("conta arquivada sai do resumo", async () => {
    const corrente = (await listAccounts(ctx.db, USER_A)).find((a) => a.name === "Corrente")!;
    await setAccountArchived(ctx.db, USER_A, corrente.id, true);
    expect((await getBalanceSummary(ctx.db, USER_A)).livreCents).toBe(0);
  });
});
