// Cenário sintético equivalente ao de referência da auditoria (valores fictícios; a estrutura é a mesma).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { enesimoDiaUtil, entraNoCenario, gastoUnicoNoCiclo, ocorrenciaNoMes, parcelasDaCompra, sugerirGastoLivre } from "@/lib/planning";
import { accountInput, installmentInput, transactionInput } from "@/lib/validation";
import { createAccount } from "@/server/accounts";
import { createInstallmentPlan } from "@/server/cards";
import { listInstitutions } from "@/server/institutions";
import { createCommitment, createEvent, createPlanned, endCommitment } from "@/server/planning";
import { projetar } from "@/server/projection";
import { createBucket, createSale, moveReserve } from "@/server/reserve";
import { setSettings } from "@/server/settings";
import { simular } from "@/server/simulator";
import { createTransaction } from "@/server/transactions";
import { createTestDb } from "./helpers/db";

describe("regras do planejamento", () => {
  it("cenários, dias úteis e parcelas", () => {
    expect(entraNoCenario("receita", "provavel", "conservador")).toBe(false);
    expect(entraNoCenario("receita", "provavel", "provavel")).toBe(true);
    expect(entraNoCenario("despesa", "incerta", "otimista")).toBe(false);
    expect(entraNoCenario("despesa", "incerta", "conservador")).toBe(true);
    expect(enesimoDiaUtil("2026-12", 5)).toBe("2026-12-07");
    expect(ocorrenciaNoMes({ dayOfMonth: 31, businessDay: false }, "2027-02")).toBe("2027-02-28");
    expect(parcelasDaCompra(490000, 5)).toEqual([98000, 98000, 98000, 98000, 98000]);
    expect(parcelasDaCompra(490000, 4)).toEqual([122500, 122500, 122500, 122500]);
    // Price: 1.000 em 3x a 2% ao mês = 346,75
    expect(parcelasDaCompra(100000, 3, 2)).toEqual([34675, 34675, 34675]);
    const serie = [
      { data: "2026-12-01", saldoCents: 200000 }, // antes da 1ª cobrança: não limita
      { data: "2026-12-07", saldoCents: 380000 },
      { data: "2027-01-07", saldoCents: 430000 },
      { data: "2027-02-07", saldoCents: 600000 },
    ];
    const venc = ["2027-01-05", "2027-02-05", "2027-03-05"];
    // reserva 3.000: jan tem folga de 1.300 para 1 cobrança; fev 3.000 para 2 cobranças (1.500 cada) → 1.300
    expect(sugerirGastoLivre(serie, 300000, venc)).toBe(130000);
    // saldo abaixo da reserva depois da 1ª cobrança → nada sobra
    expect(sugerirGastoLivre(serie, 450000, venc)).toBe(0);
    // Aceitar usar R$ 1.500 de uma reserva de 4.500 = piso de 3.000 (mesmo resultado do primeiro caso)
    expect(sugerirGastoLivre(serie, 450000 - 150000, venc)).toBe(130000);
    // Gasto único no ciclo aberto: a menor folga a partir do 1º vencimento (jan: 4.300 − 3.000)
    expect(gastoUnicoNoCiclo(serie, 300000, "2027-01-05")).toBe(130000);
    expect(gastoUnicoNoCiclo(serie, 450000, "2027-01-05")).toBe(0);
    // arredonda para baixo a R$ 50
    expect(sugerirGastoLivre([{ data: "2027-01-07", saldoCents: 312345 }], 300000, venc)).toBe(10000);
  });
});

describe("projeção de caixa (cenário sintético)", () => {
  const U = "00000000-0000-4000-8000-0000000000d1";
  const hoje = "2026-12-01";
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let conta = "";
  let cartaoA = "";
  let cartaoB = "";
  let evento = "";

  beforeAll(async () => {
    ctx = await createTestDb();
    const db = ctx.db;
    await seedUser(db, U);
    const inst = (await listInstitutions(db, U))[0]!.id;
    conta = (await createAccount(db, U, accountInput.parse({ name: "Conta", institutionId: inst, type: "salario", openingBalance: "6.000,00" }))).id;
    cartaoA = (await createAccount(db, U, accountInput.parse({ name: "Cartão A", institutionId: inst, type: "cartao_credito", closingDay: "28", dueDay: "5", creditLimit: "15.000,00" }))).id;
    cartaoB = (await createAccount(db, U, accountInput.parse({ name: "Cartão B", institutionId: inst, type: "cartao_credito", closingDay: "26", dueDay: "5" }))).id;
    await setSettings(db, U, { netIncomeCents: 500000 });
    const plano = (accountId: string, description: string, modo: string, valor: string, parcelas: string, primeiraFatura: string, pagasAntes: string, date = "2026-01-10") =>
      createInstallmentPlan(db, U, installmentInput.parse({ accountId, description, modo, valor, parcelas, date, primeiraFatura, pagasAntes }));
    await plano(cartaoA, "Relógio", "parcela", "300,00", "10", "2026-07", "4");
    await plano(cartaoA, "Hospedagem", "total", "6.000,00", "5", "", "0", "2026-11-20");
    await plano(cartaoB, "Compra B1", "parcela", "500,00", "10", "2026-08", "3");
    await plano(cartaoB, "Compra B2", "parcela", "350,00", "10", "2026-07", "4");
    const compra = (desc: string, valor: string, date: string) =>
      createTransaction(db, U, transactionInput.parse({ kind: "despesa", accountId: cartaoA, amount: valor, description: desc, date }));
    await compra("Mercado", "1.000,00", "2026-11-10");
    await compra("Farmácia", "500,00", "2026-11-12");
    await compra("Loja", "700,00", "2026-11-30");
    await createCommitment(db, U, { description: "Aluguel", kind: "despesa", amountCents: 40000, accountId: conta, categoryId: null, dayOfMonth: 5, businessDay: true, startMonth: "2026-12", endMonth: null });
    await createCommitment(db, U, { description: "Combustível", kind: "despesa", amountCents: 25000, accountId: conta, categoryId: null, dayOfMonth: 15, businessDay: false, startMonth: "2026-12", endMonth: null });
    await createCommitment(db, U, { description: "Assinatura X", kind: "despesa", amountCents: 6000, accountId: cartaoA, categoryId: null, dayOfMonth: 9, businessDay: false, startMonth: "2027-01", endMonth: null });
    await createCommitment(db, U, { description: "Assinatura Y", kind: "despesa", amountCents: 2500, accountId: cartaoA, categoryId: null, dayOfMonth: 2, businessDay: false, startMonth: "2027-01", endMonth: null });
    const b = await createBucket(db, U, { name: "Emergência", kind: "emergencia", targetCents: null });
    await moveReserve(db, U, { bucketId: b.id, date: hoje, amountCents: 400000, reason: "Venda já recebida" });
    await createSale(db, U, { description: "Bem vendido", originalCents: 300000, saleCents: 200000, expectedDate: "2026-12-15", planId: null, bucketId: b.id });
    await createPlanned(db, U, { description: "13º (2ª parcela)", kind: "receita", amountCents: null, date: "2026-12-18", accountId: conta, installments: 1, certainty: "provavel", eventId: null, paidBy: null, toReserve: true, categoryId: null });
    evento = (await createEvent(db, U, { name: "Carnaval", startDate: "2027-02-06", endDate: "2027-02-10", budgetCents: null, notes: null })).id;
  });
  afterAll(() => ctx.close());

  it("sobra mês a mês, por mês de vencimento, até a última parcela", async () => {
    const p = await projetar(ctx.db, U, { hoje, meses: 8 });
    const sobra = Object.fromEntries(p.meses.map((m) => [m.mes, m.sobraCents]));
    expect(sobra).toEqual({
      "2026-12": 500000 - (300000 + 85000 + 40000 + 25000), // fatura A fechada 3.000 + B 850 + aluguel + combustível
      "2027-01": 500000 - (220000 + 85000 + 65000), // A aberta: 700 + relógio 300 + hospedagem 1.200
      "2027-02": 500000 - (158500 + 85000 + 65000), // A: 300 + 1.200 + assinaturas 85
      "2027-03": 191500,
      "2027-04": 191500,
      "2027-05": 500000 - (38500 + 85000 + 65000), // hospedagem acabou; última do relógio
      "2027-06": 500000 - (8500 + 50000 + 65000), // só B1 no cartão B
      "2027-07": 500000 - (8500 + 65000), // todas as parcelas encerradas
    });
    expect(p.maisApertado).toEqual({ mes: "2026-12", sobraCents: 50000 });
    expect(p.ultimaParcela).toBe("2027-06");
    // Venda a receber vai para a reserva, não para a sobra; 13º sem valor aparece como incerteza
    expect(p.meses[0]).toMatchObject({ paraReservaCents: 200000, desconhecidos: ["13º (2ª parcela)"] });
    expect(p.reservaHojeCents).toBe(400000);
    expect(p.disponivelHojeCents).toBe(600000 - 400000);
  });

  it("dia a dia: acha o dia em que o saldo encosta na reserva", async () => {
    const p = await projetar(ctx.db, U, { hoje, meses: 3 });
    // 05/12 é sábado: faturas e aluguel (5º dia útil) caem em 07/12 e já encostam na reserva
    expect(p.tocaReserva).toEqual({ data: "2026-12-07", valorCents: 600000 - 300000 - 85000 - 40000 });
    // 15/12: combustível sai antes de a venda entrar (no mesmo dia, saídas primeiro)
    expect(p.menorSaldo).toEqual({ data: "2026-12-15", valorCents: 600000 - 300000 - 85000 - 40000 - 25000 });
    expect(p.faltaCaixa).toBeNull();
  });

  it("verba de gastos livres: entra nas faturas futuras e mostra quanto ainda dá para gastar", async () => {
    await setSettings(ctx.db, U, { freeSpendingCents: 100000, freeSpendingCardId: cartaoA });
    const p = await projetar(ctx.db, U, { hoje, meses: 3 });
    // No ciclo aberto já foram 700 em compras livres: restam 300
    expect(p.verba).toMatchObject({ fixoCents: 100000, usadoCents: 70000, restanteCents: 30000, fechaEm: "2026-12-28" });
    expect(p.meses[1]!.sobraCents).toBe(130000 - 30000);
    expect(p.meses[2]!.sobraCents).toBe(191500 - 100000);
    const sem = await projetar(ctx.db, U, { hoje, meses: 3, semVerba: true });
    expect(sem.meses[2]!.sobraCents).toBe(191500);
    await setSettings(ctx.db, U, { freeSpendingCents: null });
  });

  it("evento com valor desconhecido: incerteza, simulação e quem paga", async () => {
    const festa = await createPlanned(ctx.db, U, { description: "Festas", kind: "despesa", amountCents: null, date: "2027-02-08", accountId: cartaoA, installments: 1, certainty: "certa", eventId: evento, paidBy: null, toReserve: false, categoryId: null });
    await createPlanned(ctx.db, U, { description: "Ingresso dela", kind: "despesa", amountCents: 170000, date: "2027-02-08", accountId: cartaoA, installments: 1, certainty: "certa", eventId: evento, paidBy: "Namorada", toReserve: false, categoryId: null });
    const p = await projetar(ctx.db, U, { hoje, meses: 4 });
    expect(p.meses[2]!.desconhecidos).toEqual(["Festas"]);
    expect(p.meses[3]!.sobraCents).toBe(191500); // o que outra pessoa paga não entra
    const sim = await projetar(ctx.db, U, { hoje, meses: 4, simulacoes: { [festa.id]: 300000 } });
    expect(sim.meses[3]!.sobraCents).toBe(191500 - 300000); // compra em fevereiro cai na fatura que vence em março
  });

  it("cancelar assinatura remove só as cobranças futuras", async () => {
    const { listCommitments } = await import("@/server/planning");
    const x = (await listCommitments(ctx.db, U)).find((c) => c.description === "Assinatura X")!;
    await endCommitment(ctx.db, U, x.id, "2027-02");
    const p = await projetar(ctx.db, U, { hoje, meses: 6 });
    expect(p.meses[2]!.sobraCents).toBe(191500); // fev: cobrança de jan ainda vem
    expect(p.meses[3]!.sobraCents).toBe(191500); // mar: cobrança de fev ainda vem
    expect(p.meses[4]!.sobraCents).toBe(191500 + 6000); // abr: sem a assinatura
  });

  it("cenário conservador ignora entradas prováveis e o otimista ignora saídas incertas", async () => {
    await createPlanned(ctx.db, U, { description: "Freela", kind: "receita", amountCents: 50000, date: "2027-01-20", accountId: conta, installments: 1, certainty: "provavel", eventId: null, paidBy: null, toReserve: false, categoryId: null });
    await createPlanned(ctx.db, U, { description: "Conserto", kind: "despesa", amountCents: 20000, date: "2027-01-22", accountId: conta, installments: 1, certainty: "incerta", eventId: null, paidBy: null, toReserve: false, categoryId: null });
    const sobraJan = async (cenario: "conservador" | "provavel" | "otimista") => (await projetar(ctx.db, U, { hoje, meses: 2, cenario })).meses[1]!.sobraCents;
    expect(await sobraJan("conservador")).toBe(130000 - 20000);
    expect(await sobraJan("provavel")).toBe(130000 + 50000 - 20000);
    expect(await sobraJan("otimista")).toBe(130000 + 50000);
  });

  it("simulador: compara à vista, 4x e 5x sem gravar nada e recomenda pela estratégia", async () => {
    const { listTransactions } = await import("@/server/transactions");
    const antes = (await listTransactions(ctx.db, U, { mes: "2026-12" })).length;
    const r = await simular(ctx.db, U, { descricao: "Viagem", valorCents: 490000, data: "2026-12-10", accountId: cartaoA, jurosMensalPct: 0, prioridade: "planejada" }, [1, 4, 5], { hoje, meses: 8 });
    expect(r.opcoes.map((o) => [o.parcelas, o.parcelaCents])).toEqual([[1, 490000], [4, 122500], [5, 98000]]);
    const cinco = r.opcoes.find((o) => o.parcelas === 5)!;
    expect(cinco).toMatchObject({ primeiraFatura: "2027-01-05", ultimaFatura: "2027-05-05", jurosCents: 0 });
    // O limite fica preso pelo total, não pela parcela
    expect(cinco.limiteDepoisCents).toBe(r.cartao!.disponivelCents! - 490000);
    expect(r.recomendacao).toMatchObject({ tipo: "comprar", parcelas: 5 });
    expect((await listTransactions(ctx.db, U, { mes: "2026-12" })).length).toBe(antes);
  });

  it("simulador: alerta quando não cabe no limite", async () => {
    const r = await simular(ctx.db, U, { descricao: "Grande", valorCents: 5000000, data: "2026-12-10", accountId: cartaoA, jurosMensalPct: 0, prioridade: "desejo" }, [1, 10], { hoje, meses: 4 });
    expect(r.opcoes.every((o) => !o.cabeNoLimite)).toBe(true);
    expect(r.recomendacao.tipo).toBe("inviavel");
  });
});
