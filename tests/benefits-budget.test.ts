import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { previsaoReembolso, prazoRH, proximaRecarga } from "@/lib/benefits";
import { percentual, poupancaPossivel, projecao, situacao } from "@/lib/budget";
import { accountInput, transactionInput } from "@/lib/validation";
import { createAccount, listAccounts } from "@/server/accounts";
import {
  benefitOverview,
  createReimbursement,
  deleteReimbursement,
  healthExpensesWithoutRequest,
  listReimbursements,
  markReceived,
  markSent,
  undoReceived,
} from "@/server/benefits";
import { budgetOverview, setBudget } from "@/server/budget";
import { listCategoryTree } from "@/server/categories";
import { DomainError } from "@/server/errors";
import { listInstitutions } from "@/server/institutions";
import { getSettings, setSettings } from "@/server/settings";
import { createTransaction, deleteTransaction, listTransactions, monthSummary } from "@/server/transactions";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

describe("regras de reembolso e orçamento", () => {
  it("enviado até o dia 20 cai no próximo salário; depois, no seguinte", () => {
    expect(previsaoReembolso("2026-11-20")).toBe("2026-12-01");
    expect(previsaoReembolso("2026-11-21")).toBe("2027-01-04"); // 1º/1 feriado, 2 e 3 fim de semana
    expect(previsaoReembolso("2026-12-10")).toBe("2027-01-04");
    expect(prazoRH("2026-11-16")).toBe("2026-11-20");
    expect(prazoRH("2026-11-25")).toBe("2026-12-20");
  });
  it("próxima recarga do VR", () => {
    expect(proximaRecarga("2026-11-16", 20)).toBe("2026-11-20");
    expect(proximaRecarga("2026-11-20", 20)).toBe("2026-12-20");
    expect(proximaRecarga("2026-12-25", 20)).toBe("2027-01-20");
  });
  it("situação, percentual, projeção e poupança", () => {
    expect(situacao(79, 100)).toBe("ok");
    expect(situacao(80, 100)).toBe("perto");
    expect(situacao(101, 100)).toBe("passou");
    expect(situacao(50, null)).toBe("sem-limite");
    expect(percentual(150, 200)).toBe(75);
    expect(projecao(30000, "2026-11", "2026-11-10")).toBe(90000);
    expect(projecao(30000, "2026-10", "2026-11-10")).toBe(30000);
    expect(poupancaPossivel(76000, 50000)).toBe(50000);
    expect(poupancaPossivel(76000, -100)).toBe(0);
    expect(poupancaPossivel(76000, 900000)).toBe(76000);
  });
});

describe("benefícios, reembolsos e orçamento no banco", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let corrente = "";
  let vr = "";
  let consultas = "";
  let mercado = "";
  let consulta = "";
  const hoje = "2026-11-16";

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, USER_A);
    await seedUser(ctx.db, USER_B);
    const inst = (await listInstitutions(ctx.db, USER_A))[0]!.id;
    corrente = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Bradesco", institutionId: inst, type: "salario", openingBalance: "3.000,00" }))).id;
    vr = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "VR", institutionId: inst, type: "vale_refeicao", openingBalance: "500,00" }))).id;
    const arvore = await listCategoryTree(ctx.db, USER_A);
    consultas = arvore.find((c) => c.name === "Saúde")!.children.find((c) => c.name === "Consultas")!.id;
    mercado = arvore.find((c) => c.name === "Supermercado")!.id;
    consulta = (
      await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: corrente, amount: "450,00", description: "Consulta dermatologista", date: "2026-11-05", categoryId: consultas }))
    ).id;
  });
  afterAll(() => ctx.close());

  it("despesa de saúde sem pedido aparece na lista", async () => {
    const l = await healthExpensesWithoutRequest(ctx.db, USER_A, hoje);
    expect(l.map((x) => x.id)).toEqual([consulta]);
  });

  it("pedido: a enviar → enviado com previsão; valor elegível não passa do pago", async () => {
    await expect(createReimbursement(ctx.db, USER_A, { expenseId: consulta, eligibleCents: 50000, sentDate: null })).rejects.toThrow(DomainError);
    const r = await createReimbursement(ctx.db, USER_A, { expenseId: consulta, eligibleCents: 40000, sentDate: null });
    expect(r.status).toBe("a_enviar");
    await expect(createReimbursement(ctx.db, USER_A, { expenseId: consulta, eligibleCents: null, sentDate: null })).rejects.toThrow("já tem");
    await markSent(ctx.db, USER_A, r.id, "2026-11-18");
    const [p] = await listReimbursements(ctx.db, USER_A);
    expect(p).toMatchObject({ status: "enviado", expectedDate: "2026-12-01" });
    expect(await healthExpensesWithoutRequest(ctx.db, USER_A, hoje)).toHaveLength(0);
    const ov = await benefitOverview(ctx.db, USER_A, hoje);
    expect(ov.saude).toMatchObject({ limiteCents: 200000, usadoCents: 40000, disponivelCents: 160000, aReceberCents: 40000, proximaPrevisao: "2026-12-01" });
  });

  it("outro usuário não vê nem mexe", async () => {
    expect(await listReimbursements(ctx.db, USER_B)).toHaveLength(0);
    await expect(createReimbursement(ctx.db, USER_B, { expenseId: consulta, eligibleCents: null, sentDate: null })).rejects.toThrow(DomainError);
  });

  it("recebido: entra no saldo, não vira receita e abate a despesa do mês da consulta", async () => {
    const [p] = await listReimbursements(ctx.db, USER_A);
    const antes = await monthSummary(ctx.db, USER_A, "2026-11");
    expect(antes.despesasCents).toBe(45000);
    await markReceived(ctx.db, USER_A, p!.id, { amountCents: 40000, date: "2026-12-01", accountId: corrente });
    const saldo = (await listAccounts(ctx.db, USER_A)).find((a) => a.id === corrente)!.balanceCents;
    expect(saldo).toBe(300000 - 45000 + 40000);
    const nov = await monthSummary(ctx.db, USER_A, "2026-11");
    expect(nov.despesasCents).toBe(5000);
    expect(nov.reembolsadoCents).toBe(40000);
    expect(nov.porCategoria.find((c) => c.nome === "Saúde")?.totalCents).toBe(5000);
    const dez = await monthSummary(ctx.db, USER_A, "2026-12");
    expect(dez.receitasCents).toBe(0);
    const credito = (await listTransactions(ctx.db, USER_A, { mes: "2026-12" }))[0]!;
    expect(credito.reimbursesId).toBe(consulta);
  });

  it("desfazer o recebimento volta a enviado e tira o crédito", async () => {
    const [p] = await listReimbursements(ctx.db, USER_A);
    await undoReceived(ctx.db, USER_A, p!.id);
    expect((await listReimbursements(ctx.db, USER_A))[0]!.status).toBe("enviado");
    expect(await listTransactions(ctx.db, USER_A, { mes: "2026-12" })).toHaveLength(0);
    expect((await monthSummary(ctx.db, USER_A, "2026-11")).despesasCents).toBe(45000);
  });

  it("receita já importada do extrato vira o crédito do reembolso, sem duplicar", async () => {
    const importada = await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "receita", accountId: corrente, amount: "400,00", description: "TED RH", date: "2026-12-02" }));
    const [p] = await listReimbursements(ctx.db, USER_A);
    const r = await markReceived(ctx.db, USER_A, p!.id, { amountCents: 40000, date: "2026-12-01", accountId: corrente });
    expect(r).toMatchObject({ creditId: importada.id, reaproveitou: true });
    expect(await listTransactions(ctx.db, USER_A, { mes: "2026-12" })).toHaveLength(1);
    expect((await monthSummary(ctx.db, USER_A, "2026-12")).receitasCents).toBe(0);
    // apagar o crédito devolve o pedido para enviado
    await deleteTransaction(ctx.db, USER_A, importada.id);
    expect((await listReimbursements(ctx.db, USER_A))[0]).toMatchObject({ status: "enviado", receivedCents: null });
  });

  it("excluir o pedido", async () => {
    const [p] = await listReimbursements(ctx.db, USER_A);
    await deleteReimbursement(ctx.db, USER_A, p!.id);
    expect(await listReimbursements(ctx.db, USER_A)).toHaveLength(0);
  });

  it("VR: gasto e recarga do mês", async () => {
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: vr, amount: "42,00", description: "Restaurante", date: "2026-11-10" }));
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "receita", accountId: vr, amount: "2.152,00", description: "Recarga", date: "2026-11-03" }));
    const ov = await benefitOverview(ctx.db, USER_A, hoje);
    expect(ov.vr[0]).toMatchObject({ usadoCents: 4200, entrouCents: 215200 });
    expect(ov.recargaVR).toBe("2026-11-20");
  });

  it("orçamento: limite, usado, alerta e saldo projetado", async () => {
    await setBudget(ctx.db, USER_A, mercado, 50000);
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: corrente, amount: "420,00", description: "Mercado", date: "2026-11-12", categoryId: mercado }));
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: corrente, amount: "100,00", description: "Conta de luz", date: "2026-11-25", status: "pendente" }));
    const o = await budgetOverview(ctx.db, USER_A, "2026-11", hoje);
    const l = o.linhas.find((x) => x.categoryId === mercado)!;
    expect(l).toMatchObject({ limiteCents: 50000, usadoCents: 42000, disponivelCents: 8000, percentual: 84, situacao: "perto" });
    expect(o.linhas[0]!.categoryId).toBe(mercado); // com limite primeiro
    expect(o.alertas.map((a) => a.categoryId)).toEqual([mercado]);
    expect(o.planejadoCents).toBe(50000);
    // livre hoje = 3.000 − 450 − 420 (a pendente não mexe no saldo)
    expect(o.futuro).toMatchObject({ livreHojeCents: 213000, despesasPendentesCents: 10000, saldoProjetadoCents: 203000, poupancaPossivelCents: 76000 });
    await expect(setBudget(ctx.db, USER_A, consultas, 100)).rejects.toThrow("principal");
    await setBudget(ctx.db, USER_A, mercado, null);
    expect((await budgetOverview(ctx.db, USER_A, "2026-11", hoje)).planejadoCents).toBe(0);
  });

  it("configurações: padrão da especificação e ajuste", async () => {
    expect(await getSettings(ctx.db, USER_B)).toMatchObject({ healthAllowanceCents: 200000, savingsGoalCents: 76000 });
    await setSettings(ctx.db, USER_B, { savingsGoalCents: 50000 });
    // getSettings usa cache por requisição só dentro do React; aqui lê de novo
    const { userSettings } = await import("@/db/schema");
    const rows = await ctx.db.select().from(userSettings);
    expect(rows.find((r) => r.userId === USER_B)?.savingsGoalCents).toBe(50000);
  });
});

describe("editar conta: saldo de hoje", () => {
  it("recalcula o saldo inicial para o saldo atual bater, mantendo os lançamentos", async () => {
    const { updateAccount } = await import("@/server/accounts");
    // Usuário novo: o seed guarda em memória quem já foi preparado
    const U = "00000000-0000-4000-8000-0000000000c1";
    const ctx = await createTestDb();
    await seedUser(ctx.db, U);
    const inst = (await listInstitutions(ctx.db, U))[0]!.id;
    const vr = await createAccount(ctx.db, U, accountInput.parse({ name: "Vale Refeição", institutionId: inst, type: "vale_refeicao" }));
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: vr.id, amount: "42,00", description: "Almoço", date: "2026-11-10" }));
    await updateAccount(ctx.db, U, { id: vr.id, name: "VR Pluxee", balance: 64027, creditLimit: null, closingDay: null, dueDay: null });
    const c = (await listAccounts(ctx.db, U)).find((a) => a.id === vr.id)!;
    expect(c).toMatchObject({ name: "VR Pluxee", balanceCents: 64027, openingBalanceCents: 64027 + 4200 });
    // sem saldo: só renomeia
    await updateAccount(ctx.db, U, { id: vr.id, name: "VR", balance: null, creditLimit: null, closingDay: null, dueDay: null });
    expect((await listAccounts(ctx.db, U)).find((a) => a.id === vr.id)!.balanceCents).toBe(64027);
    await expect(updateAccount(ctx.db, USER_B, { id: vr.id, name: "x", balance: 1, creditLimit: null, closingDay: null, dueDay: null })).rejects.toThrow(DomainError);
    await ctx.close();
  });
});

describe("conta de outra pessoa e dívida do cartão", () => {
  it("gastos na conta do pai não entram nas despesas, no orçamento nem no dinheiro livre", async () => {
    const { getBalanceSummary } = await import("@/server/accounts");
    const U = "00000000-0000-4000-8000-0000000000c2";
    const ctx = await createTestDb();
    await seedUser(ctx.db, U);
    const inst = (await listInstitutions(ctx.db, U))[0]!.id;
    const minha = await createAccount(ctx.db, U, accountInput.parse({ name: "Minha", institutionId: inst, type: "corrente", openingBalance: "1.000,00" }));
    const pai = await createAccount(ctx.db, U, accountInput.parse({ name: "Conta do pai", institutionId: inst, type: "terceiros", openingBalance: "5.000,00" }));
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: minha.id, amount: "100,00", description: "Mercado", date: "2026-11-10" }));
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: pai.id, amount: "250,00", description: "Restaurante", date: "2026-11-11" }));
    const r = await monthSummary(ctx.db, U, "2026-11");
    expect(r).toMatchObject({ despesasCents: 10000, pagoPorTerceirosCents: 25000 });
    expect((await getBalanceSummary(ctx.db, U)).livreCents).toBe(90000);
    await ctx.close();
  });

  it("cartão: o valor devido é digitado positivo e vira dívida", async () => {
    const { updateAccount, getBalanceSummary } = await import("@/server/accounts");
    const U = "00000000-0000-4000-8000-0000000000c3";
    const ctx = await createTestDb();
    await seedUser(ctx.db, U);
    const inst = (await listInstitutions(ctx.db, U))[0]!.id;
    const card = await createAccount(ctx.db, U, accountInput.parse({ name: "Cartão", institutionId: inst, type: "cartao_credito", openingBalance: "1.250,00", closingDay: "25", dueDay: "10" }));
    expect((await getBalanceSummary(ctx.db, U)).cartaoDevedorCents).toBe(125000);
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: card.id, amount: "100,00", description: "Compra", date: "2026-11-10" }));
    await updateAccount(ctx.db, U, { id: card.id, name: "Cartão", balance: 200000, creditLimit: null, closingDay: 25, dueDay: 10 });
    expect((await listAccounts(ctx.db, U))[0]!.balanceCents).toBe(-200000);
    await ctx.close();
  });
});

describe("saldo conferido", () => {
  it("lançamento anterior ao saldo de hoje não mexe no saldo; de hoje em diante, mexe", async () => {
    const { updateAccount } = await import("@/server/accounts");
    const U = "00000000-0000-4000-8000-0000000000c4";
    const ctx = await createTestDb();
    await seedUser(ctx.db, U);
    const inst = (await listInstitutions(ctx.db, U))[0]!.id;
    const c = await createAccount(ctx.db, U, accountInput.parse({ name: "Conta", institutionId: inst, type: "corrente", openingBalance: "1.000,00", openingDate: "2026-11-26" }));
    const saldo = async () => (await listAccounts(ctx.db, U)).find((a) => a.id === c.id)!.balanceCents;
    const antiga = await createTransaction(ctx.db, U, transactionInput.parse({ kind: "receita", accountId: c.id, amount: "250,00", description: "Venda já no saldo", date: "2026-11-20" }));
    expect(await saldo()).toBe(100000);
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: c.id, amount: "40,00", description: "Hoje", date: "2026-11-26" }));
    expect(await saldo()).toBe(96000);
    await deleteTransaction(ctx.db, U, antiga.id);
    expect(await saldo()).toBe(96000);
    // Editar o saldo de hoje continua batendo
    await updateAccount(ctx.db, U, { id: c.id, name: "Conta", balance: 50000, creditLimit: null, closingDay: null, dueDay: null });
    expect(await saldo()).toBe(50000);
    await ctx.close();
  });
});
