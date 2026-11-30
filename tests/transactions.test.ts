import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { efeitoNaConta, totalizar } from "@/lib/ledger";
import { merchantKey, sugerirCategoria } from "@/lib/merchant";
import { accountInput, transactionInput } from "@/lib/validation";
import { createAccount, getBalanceSummary, listAccounts } from "@/server/accounts";
import { listCategoryTree } from "@/server/categories";
import { DomainError } from "@/server/errors";
import { listInstitutions } from "@/server/institutions";
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  monthSummary,
  suggestCategory,
  updateTransaction,
} from "@/server/transactions";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

describe("regras contábeis", () => {
  const pago = "pago" as const;
  it("transferência sai da origem, entra no destino e não é gasto", () => {
    const t = { kind: "transferencia" as const, accountId: "c", toAccountId: "k", amountCents: 1000, status: pago };
    expect(efeitoNaConta(t, "c")).toBe(-1000);
    expect(efeitoNaConta(t, "k")).toBe(1000);
    expect(totalizar([t]).despesasCents).toBe(0);
  });
  it("pendente não mexe no saldo", () => {
    expect(efeitoNaConta({ kind: "despesa", accountId: "c", toAccountId: null, amountCents: 500, status: "pendente" }, "c")).toBe(0);
  });
});

describe("estabelecimento e sugestão", () => {
  it("normaliza o nome", () => {
    expect(merchantKey("Zig*Bar Exemplo")).toBe("bar exemplo");
    expect(merchantKey("IFD*Lanchonete Exemplo")).toBe("lanchonete exemplo");
    expect(merchantKey("Ingressos Exemplo 2/3")).toBe("ingressos exemplo");
    expect(merchantKey("Armazém Urbano")).toBe("armazem urbano");
    expect(merchantKey("123 *")).toBeNull();
  });
  it("aprendido vence palavra-chave; parecido tem confiança média", () => {
    const cats = [
      { id: "rest", name: "Restaurantes" },
      { id: "bar", name: "Bares" },
    ];
    expect(sugerirCategoria("Lanchonete Exemplo", [], cats)).toEqual({ categoryId: "rest", confianca: "media", origem: "palavra-chave" });
    const regras = [{ merchantKey: "armazem urbano", categoryId: "bar", hits: 3 }];
    expect(sugerirCategoria("Armazem Urbano", regras, cats)?.confianca).toBe("alta");
    expect(sugerirCategoria("Armazem Urbano Barra", regras, cats)).toEqual({ categoryId: "bar", confianca: "media", origem: "aprendido" });
    expect(sugerirCategoria("Loja Desconhecida", [], cats)).toBeNull();
  });
});

describe("validação de lançamento", () => {
  const conta = "11111111-1111-4111-8111-111111111111";
  const outra = "22222222-2222-4222-8222-222222222222";
  it("exige data ou 'a confirmar'", () => {
    expect(transactionInput.safeParse({ kind: "despesa", accountId: conta, amount: "10", description: "x" }).success).toBe(false);
    expect(transactionInput.safeParse({ kind: "despesa", accountId: conta, amount: "10", description: "x", aConfirmar: "on" }).success).toBe(true);
  });
  it("transferência precisa de destino diferente e não tem categoria", () => {
    const base = { kind: "transferencia", accountId: conta, amount: "10", description: "x", date: "2026-11-07" };
    expect(transactionInput.safeParse(base).success).toBe(false);
    expect(transactionInput.safeParse({ ...base, toAccountId: conta }).success).toBe(false);
    expect(transactionInput.safeParse({ ...base, toAccountId: outra, categoryId: conta }).success).toBe(false);
    expect(transactionInput.safeParse({ ...base, toAccountId: outra }).success).toBe(true);
  });
  it("valor precisa ser positivo", () => {
    expect(transactionInput.safeParse({ kind: "despesa", accountId: conta, amount: "0", description: "x", date: "2026-11-07" }).success).toBe(false);
  });
});

describe("repositório de lançamentos", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  const ids: Record<string, string> = {};
  const cat: Record<string, string> = {};
  const lanc = (o: Record<string, string>) => transactionInput.parse({ date: "2026-11-05", ...o });

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, USER_A);
    await seedUser(ctx.db, USER_B);
    const inst = (await listInstitutions(ctx.db, USER_A))[0]!.id;
    const mk = async (name: string, type: string, extra: Record<string, string> = {}) =>
      (ids[name] = (await createAccount(ctx.db, USER_A, accountInput.parse({ name, institutionId: inst, type, ...extra }))).id);
    await mk("Corrente", "corrente", { openingBalance: "1.000,00" });
    await mk("Cartão", "cartao_credito", { closingDay: "28", dueDay: "5" });
    await mk("VR", "vale_refeicao");
    for (const c of await listCategoryTree(ctx.db, USER_A)) {
      cat[c.name] = c.id;
      for (const f of c.children) cat[f.name] = f.id;
    }
  });
  afterAll(() => ctx.close());

  it("compra no cartão é despesa uma vez; pagar a fatura é transferência e não duplica o gasto", async () => {
    await createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.Cartão!, amount: "200,00", description: "Restaurante X", categoryId: cat.Restaurantes! }));
    await createTransaction(ctx.db, USER_A, lanc({ kind: "transferencia", accountId: ids.Corrente!, toAccountId: ids.Cartão!, amount: "200,00", description: "Pagamento fatura" }));
    const contas = await listAccounts(ctx.db, USER_A);
    expect(contas.find((c) => c.name === "Corrente")!.balanceCents).toBe(80000);
    expect(contas.find((c) => c.name === "Cartão")!.balanceCents).toBe(0);
    const r = await monthSummary(ctx.db, USER_A, "2026-11");
    expect(r.despesasCents).toBe(20000);
    expect(r.transferidoCents).toBe(20000);
  });

  it("gasto com VR reduz o VR e não o dinheiro livre", async () => {
    await createTransaction(ctx.db, USER_A, lanc({ kind: "receita", accountId: ids.VR!, amount: "1.980,00", description: "Crédito Pluxee", categoryId: cat["Outras receitas"]! }));
    await createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.VR!, amount: "35,80", description: "Lanchonete Exemplo", categoryId: cat.Restaurantes! }));
    const s = await getBalanceSummary(ctx.db, USER_A);
    expect(s.livreCents).toBe(80000);
    expect(s.beneficiosCents.vale_refeicao).toBe(194420);
  });

  it("pendente e 'a confirmar' sem data não entram no saldo nem no mês", async () => {
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: ids.Corrente!, amount: "70", description: "Pix bebida", aConfirmar: "on", status: "pendente" }));
    expect((await listAccounts(ctx.db, USER_A)).find((c) => c.name === "Corrente")!.balanceCents).toBe(80000);
    const r = await monthSummary(ctx.db, USER_A, "2026-11");
    expect(r.semData).toBe(1);
    expect(r.aConfirmar).toBe(1);
    expect((await listTransactions(ctx.db, USER_A, { mes: "sem-data" })).map((t) => t.description)).toEqual(["Pix bebida"]);
  });

  it("aprende com a sua classificação e corrige quando você muda", async () => {
    const t = await createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.Cartão!, amount: "94,16", description: "Armazem Urbano", categoryId: cat.Restaurantes! }));
    expect((await suggestCategory(ctx.db, USER_A, "ARMAZEM URBANO"))?.categoryId).toBe(cat.Restaurantes);
    await updateTransaction(ctx.db, USER_A, t.id, lanc({ kind: "despesa", accountId: ids.Cartão!, amount: "94,16", description: "Armazem Urbano", categoryId: cat.Bares! }));
    expect(await suggestCategory(ctx.db, USER_A, "Armazém Urbano")).toEqual({ categoryId: cat.Bares, confianca: "alta", origem: "aprendido" });
    // Aprendizado é por usuário
    expect((await suggestCategory(ctx.db, USER_B, "Armazem Urbano"))?.origem).not.toBe("aprendido");
  });

  it("agrupa despesas pela categoria principal", async () => {
    await createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.Corrente!, amount: "23", description: "Ônibus", categoryId: cat["Ônibus"]! }));
    const r = await monthSummary(ctx.db, USER_A, "2026-11");
    expect(r.porCategoria.find((c) => c.nome === "Transporte")?.totalCents).toBe(2300);
  });

  it("bloqueia categoria de receita em despesa e conta de outro usuário", async () => {
    await expect(
      createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.Corrente!, amount: "1", description: "x", categoryId: cat.Salário! })),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      createTransaction(ctx.db, USER_B, lanc({ kind: "despesa", accountId: ids.Corrente!, amount: "1", description: "x" })),
    ).rejects.toThrow("Conta não encontrada");
    expect(await listTransactions(ctx.db, USER_B)).toHaveLength(0);
  });

  it("excluir remove do saldo e da lista, sem apagar do banco", async () => {
    const t = await createTransaction(ctx.db, USER_A, lanc({ kind: "despesa", accountId: ids.Corrente!, amount: "100", description: "Teste" }));
    await deleteTransaction(ctx.db, USER_A, t.id);
    expect((await listTransactions(ctx.db, USER_A, { busca: "Teste" })).length).toBe(0);
    expect((await listAccounts(ctx.db, USER_A)).find((c) => c.name === "Corrente")!.balanceCents).toBe(77700);
    await expect(deleteTransaction(ctx.db, USER_B, t.id)).rejects.toBeInstanceOf(DomainError);
  });
});
