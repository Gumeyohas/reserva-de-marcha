import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { accountInput, installmentInput, transactionInput } from "@/lib/validation";
import { createAccount, listAccounts } from "@/server/accounts";
import { commitments, createInstallmentPlan, getStatement, listCards, listSubscriptions, setNetIncome } from "@/server/cards";
import { DomainError } from "@/server/errors";
import { listInstitutions } from "@/server/institutions";
import { createTransaction, deleteTransaction, monthSummary, updateTransaction } from "@/server/transactions";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

describe("cartões, faturas e parcelas", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let cartao = "";
  let corrente = "";
  const hoje = "2026-11-08";

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, USER_A);
    await seedUser(ctx.db, USER_B);
    const inst = (await listInstitutions(ctx.db, USER_A))[0]!.id;
    cartao = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Nubank", institutionId: inst, type: "cartao_credito", creditLimit: "6.000,00", closingDay: "28", dueDay: "5" }))).id;
    corrente = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Corrente", institutionId: inst, type: "corrente", openingBalance: "5.000,00" }))).id;
  });
  afterAll(() => ctx.close());

  it("parcelamento novo: despesa única na data da compra, parcelas distribuídas nas faturas", async () => {
    await createInstallmentPlan(ctx.db, USER_A, installmentInput.parse({ accountId: cartao, description: "Óticas Fuel", valor: "1.200,00", parcelas: "3", date: "2026-11-10" }));
    const nov = await getStatement(ctx.db, USER_A, cartao, "2026-11", hoje);
    const dez = await getStatement(ctx.db, USER_A, cartao, "2026-12", hoje);
    expect(nov.itens.find((i) => i.tipo === "parcela")).toMatchObject({ parcela: "1/3", valorCents: 40000 });
    expect(dez.itens.find((i) => i.tipo === "parcela")).toMatchObject({ parcela: "2/3", valorCents: 40000 });
    // No orçamento, a compra parcelada pesa pela parcela da fatura que vence no mês (não os 1.200 de uma vez)
    expect((await monthSummary(ctx.db, USER_A, "2026-11")).despesasCents).toBe(0);
    expect((await monthSummary(ctx.db, USER_A, "2026-12"))).toMatchObject({ despesasCents: 40000, parcelasCents: 40000 });
  });

  it("parcelamento antigo: só o que falta vira dívida e compromisso", async () => {
    await createInstallmentPlan(
      ctx.db,
      USER_A,
      installmentInput.parse({ accountId: cartao, description: "Loja Exemplo", modo: "parcela", valor: "187,45", parcelas: "10", date: "2026-07-20", primeiraFatura: "2026-08", pagasAntes: "3" }),
    );
    const card = (await listCards(ctx.db, USER_A)).find((c) => c.id === cartao)!;
    expect(card.dividaCents).toBe(120000 + 18745 * 7); // 1.200 + 7 × 187,45
    expect(card.disponivelCents).toBe(600000 - card.dividaCents);
    const nov = await getStatement(ctx.db, USER_A, cartao, "2026-11", hoje);
    expect(nov.itens.find((i) => i.descricao === "Loja Exemplo")?.parcela).toBe("4/10");
  });

  it("compra à vista entra na fatura pelo fechamento; estorno abate", async () => {
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "100", description: "Antes do fechamento", date: "2026-11-27" }));
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "50", description: "No dia do fechamento", date: "2026-11-28" }));
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "receita", accountId: cartao, amount: "20", description: "Estorno", date: "2026-11-20" }));
    const nov = await getStatement(ctx.db, USER_A, cartao, "2026-11", hoje);
    expect(nov.itens.some((i) => i.descricao === "No dia do fechamento")).toBe(false);
    expect(nov.totalCents).toBe(40000 + 18745 * 1 + 10000 - 2000);
    expect(nov.situacao).toBe("aberta");
    expect(nov.vencimento).toBe("2026-12-05");
  });

  it("pagamento da fatura é transferência e marca a fatura como paga", async () => {
    const nov = await getStatement(ctx.db, USER_A, cartao, "2026-11", hoje);
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "transferencia", accountId: corrente, toAccountId: cartao, amount: String(nov.totalCents / 100).replace(".", ","), description: "Pagamento fatura", date: "2026-12-03" }));
    const paga = await getStatement(ctx.db, USER_A, cartao, "2026-11", "2026-12-04");
    expect(paga.pagoCents).toBe(nov.totalCents);
    expect(paga.situacao).toBe("paga");
    expect((await getStatement(ctx.db, USER_A, cartao, "2026-11", "2026-12-06")).situacao).toBe("paga");
  });

  it("renda comprometida por fatura usa só parcelas", async () => {
    await setNetIncome(ctx.db, USER_A, 410000);
    const c = await commitments(ctx.db, USER_A, 6, hoje);
    // Linhas por mês de VENCIMENTO: a fatura que fecha em novembro vence em dezembro
    expect(c.linhas[0]!.mes).toBe("2026-11");
    expect(c.linhas[1]).toMatchObject({ mes: "2026-12", parcelasCents: 40000 + 18745, percentual: 14 });
    expect(c.linhas[3]).toMatchObject({ mes: "2027-02", parcelasCents: 40000 + 18745 });
    expect(c.linhas[4]!.parcelasCents).toBe(18745);
    expect(c.planos[0]!.description).toBe("Loja Exemplo");
    expect((await commitments(ctx.db, USER_B, 6, hoje)).planos).toHaveLength(0);
  });

  it("valor da compra parcelada não pode ser editado pelo lançamento; excluir remove o plano", async () => {
    const p = await createInstallmentPlan(ctx.db, USER_A, installmentInput.parse({ accountId: cartao, description: "Amazon", valor: "659,00", parcelas: "10", date: "2026-11-01" }));
    const { transactionId } = (await (await import("@/server/cards")).listPlans(ctx.db, USER_A)).find((x) => x.id === p.id)!;
    await expect(
      updateTransaction(ctx.db, USER_A, transactionId, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "1", description: "Amazon", date: "2026-11-01" })),
    ).rejects.toBeInstanceOf(DomainError);
    await updateTransaction(ctx.db, USER_A, transactionId, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "659,00", description: "Amazon livros", date: "2026-11-01" }));
    await deleteTransaction(ctx.db, USER_A, transactionId);
    expect((await commitments(ctx.db, USER_A, 6, hoje)).planos.some((x) => x.description.startsWith("Amazon"))).toBe(false);
  });

  it("assinaturas: última cobrança recorrente de cada serviço; outro usuário não registra no meu cartão", async () => {
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "52,90", description: "Anthropic Claude", date: "2026-10-09", recurring: "on" }));
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "52,90", description: "Anthropic Claude", date: "2026-11-09", recurring: "on" }));
    const subs = await listSubscriptions(ctx.db, USER_A, cartao);
    expect(subs).toHaveLength(1);
    expect(subs[0]!.date).toBe("2026-11-09");
    await expect(
      createInstallmentPlan(ctx.db, USER_B, installmentInput.parse({ accountId: cartao, description: "x", valor: "100", parcelas: "2", date: "2026-11-01" })),
    ).rejects.toThrow("Cartão não encontrado");
    expect((await listAccounts(ctx.db, USER_B)).length).toBe(0);
  });
});
