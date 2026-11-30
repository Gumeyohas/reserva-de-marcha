import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { lerOfx } from "@/lib/import/bancos";
import { lerFaturaNubank } from "@/lib/import/nubank";
import { lerExtratoPluxee } from "@/lib/import/pluxee";
import { accountInput, institutionInput, transactionInput } from "@/lib/validation";
import { createAccount, listAccounts } from "@/server/accounts";
import { commitments, getStatement, listCards } from "@/server/cards";
import { listInstitutions, createInstitution } from "@/server/institutions";
import { confirmarImportacao, desfazerImportacao, prepararRevisao, type Revisao } from "@/server/imports";
import { createTransaction, listTransactions, monthSummary } from "@/server/transactions";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

const fatura = [
  "FATURA 05 NOV 2026 | EMISSÃO E ENVIO 29 OUT 2026",
  "Período vigente: 28 SET a 29 OUT",
  "Nu Pagamentos S.A.",
  "RESUMO DA FATURA ATUAL",
  "Total a pagar | R$ 561,70",
  "TRANSAÇÕES | DE 28 SET A 29 OUT",
  "28 SET | •••• 0000 | Zp *Loja Exemplo - Parcela 4/10 | R$ 187,45",
  "03 OUT | •••• 0000 | Mp *Loja Online - Parcela 1/2 | R$ 96,30",
  "11 OUT | •••• 0000 | Lanchonete Exemplo | R$ 100,00",
  "23 OUT | •••• 0000 | Fulana Exemplo | R$ 17,50",
  "23 OUT | •••• 0000 | Fulana Exemplo | R$ 17,50",
  "09 OUT | •••• 0000 | Github Exemplo Sub | R$ 52,90",
  '09 OUT | IOF de "Github Exemplo Sub" | R$ 4,02',
  "12 OUT | •••• 0000 | Zig*Bar Exemplo | R$ 88,20",
  "01 OUT | Pagamento em 01 OUT | −R$ 2.950,00",
];

const pluxee = [
  "Pluxee", "Refeição", "Saldo disponível", "R$ 640,27",
  "21 outubro 2026", "Lanchonete Exemplo | -R$ 35,80", "Compra no Refeição • 14:09",
  "Disponibilizacao De Beneficio Online (credito) | +R$ 1.980,00", "Refeição • 00:00",
];

const confirmar = (r: Revisao, extra: Partial<Parameters<typeof confirmarImportacao>[2]> = {}) => ({
  accountId: r.accountId,
  formato: r.formato,
  fileName: "arquivo.pdf",
  faturaMes: r.meta.faturaMes ?? null,
  periodo: r.meta.periodo ?? null,
  ignorados: r.linhas.filter((l) => !l.incluir).length,
  ajustarSaldoCents: null,
  linhas: r.linhas
    .filter((l) => l.incluir)
    .map((l) => ({ hash: l.hash, date: l.date, description: l.description, amountCents: l.amountCents, kind: l.kind, tipo: l.tipo, categoryId: l.categoryId, contraparteId: l.contraparteId, parcela: l.parcela, dataNaFatura: l.dataNaFatura })),
  ...extra,
});

describe("importação", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let cartao = "";
  let vr = "";
  let corrente = "";

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, USER_A);
    await seedUser(ctx.db, USER_B);
    const insts = await listInstitutions(ctx.db, USER_A);
    const nu = insts.find((i) => i.name === "Nubank")!.id;
    const plx = insts.find((i) => i.name === "Pluxee")!.id;
    cartao = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Cartão Nubank", institutionId: nu, type: "cartao_credito", closingDay: "29", dueDay: "5", creditLimit: "10.000,00" }))).id;
    vr = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "VR", institutionId: plx, type: "vale_refeicao" }))).id;
    corrente = (await createAccount(ctx.db, USER_A, accountInput.parse({ name: "Bradesco", institutionId: insts.find((i) => i.name === "Bradesco")!.id, type: "corrente", openingBalance: "2.000,00" }))).id;
  });
  afterAll(() => ctx.close());

  it("fatura: detecta o cartão, sugere categorias e marca o lançamento feito à mão", async () => {
    // Lançamento feito à mão antes (mesmo valor, data próxima): deve aparecer como possível duplicata
    await createTransaction(ctx.db, USER_A, transactionInput.parse({ kind: "despesa", accountId: cartao, amount: "100,00", description: "McDonalds", date: "2026-10-12" }));
    const r = await prepararRevisao(ctx.db, USER_A, lerFaturaNubank(fatura));
    expect(r.accountId).toBe(cartao);
    const mc = r.linhas.find((l) => l.description === "Lanchonete Exemplo")!;
    expect(mc.duplicada?.motivo).toBe("lancada_a_mao");
    expect(mc.incluir).toBe(false);
    expect(r.linhas.find((l) => l.tipo === "tarifa")!.categoryId).not.toBeNull();
    expect(r.linhas.find((l) => l.description === "Github Exemplo Sub")!.origemCategoria).toBe("palavra-chave");
    // Dois lançamentos idênticos no mesmo dia têm impressões diferentes
    const lili = r.linhas.filter((l) => l.description === "Fulana Exemplo");
    expect(new Set(lili.map((l) => l.hash)).size).toBe(2);
    expect(r.linhas.find((l) => l.tipo === "pagamento_fatura")!.contraparteId).toBe(corrente);
  });

  it("confirma: compras, IOF e parcelamentos (antigo e novo) entram certos", async () => {
    const r = await prepararRevisao(ctx.db, USER_A, lerFaturaNubank(fatura));
    const res = await confirmarImportacao(ctx.db, USER_A, confirmar(r));
    expect(res).toMatchObject({ importados: 7, parcelamentos: 2, repetidos: 0 });
    const c = await commitments(ctx.db, USER_A, 3, "2026-10-15");
    const olx = c.planos.find((p) => p.description === "Zp *Loja Exemplo")!;
    expect(olx).toMatchObject({ installments: 10, paidBefore: 3, restantes: 7, restanteCents: 18745 * 7 });
    // A fatura de outubro mostra a 4ª parcela da Loja Exemplo e a 1ª da Loja Online
    const out = await getStatement(ctx.db, USER_A, cartao, "2026-10", "2026-10-15");
    expect(out.itens.filter((i) => i.tipo === "parcela").map((i) => i.parcela).sort()).toEqual(["1/2", "4/10"]);
    // Compra antiga parcelada não entra no gasto de outubro (data da compra desconhecida); a nova entra
    const mes = await monthSummary(ctx.db, USER_A, "2026-10");
    // Parceladas contam pela parcela do mês de vencimento (a fatura de outubro vence em novembro)
    expect(mes.despesasCents).toBe(10000 + 1750 * 2 + 5290 + 402 + 8820);
  });

  it("importar o mesmo arquivo de novo não duplica nada", async () => {
    const r = await prepararRevisao(ctx.db, USER_A, lerFaturaNubank(fatura));
    expect(r.linhas.filter((l) => l.incluir)).toHaveLength(0);
    expect(r.linhas.find((l) => l.parcela?.atual === 4)!.duplicada?.motivo).toBe("parcelamento_existente");
    // Mesmo forçando o envio, o banco recusa as repetidas
    const forcado = confirmar(r);
    forcado.linhas = r.linhas.filter((l) => l.tipo === "compra" && l.duplicada?.motivo === "ja_importada").map((l) => ({ hash: l.hash, date: l.date, description: l.description, amountCents: l.amountCents, kind: l.kind, tipo: l.tipo, categoryId: null, contraparteId: null }));
    const res = await confirmarImportacao(ctx.db, USER_A, forcado);
    expect(res.importados).toBe(0);
  });

  it("fatura do mês seguinte reconhece o parcelamento já cadastrado", async () => {
    const proxima = ["FATURA 05 DEZ 2026", "Período vigente: 29 OUT a 28 NOV", "Nu Pagamentos S.A.", "TRANSAÇÕES | DE 29 OUT A 28 NOV", "29 OUT | •••• 0000 | Zp *Loja Exemplo - Parcela 5/10 | R$ 187,45"];
    const r = await prepararRevisao(ctx.db, USER_A, lerFaturaNubank(proxima));
    expect(r.linhas[0]!.duplicada?.motivo).toBe("parcelamento_existente");
  });

  it("extrato Pluxee vai para o VR e ajusta o saldo inicial para bater com o extrato", async () => {
    const r = await prepararRevisao(ctx.db, USER_A, lerExtratoPluxee(pluxee));
    expect(r.accountId).toBe(vr);
    const credito = r.linhas.find((l) => l.kind === "receita")!;
    expect(credito.categoryId).toBeNull(); // não sugere categoria de despesa para crédito
    await confirmarImportacao(ctx.db, USER_A, confirmar(r, { ajustarSaldoCents: 64027 }));
    const saldoVr = (await listAccounts(ctx.db, USER_A)).find((a) => a.id === vr)!.balanceCents;
    expect(saldoVr).toBe(64027);
  });

  it("extrato do banco: pagamento da fatura vira transferência para o cartão (não é gasto)", async () => {
    const ofx = `<OFX><BANKTRANLIST>
<STMTTRN><DTPOSTED>20261105<TRNAMT>-561.70<FITID>B1<MEMO>PAGAMENTO FATURA NUBANK</STMTTRN>
<STMTTRN><DTPOSTED>20261103<TRNAMT>4100.00<FITID>B2<MEMO>SALARIO</STMTTRN>
</BANKTRANLIST></OFX>`;
    const r = await prepararRevisao(ctx.db, USER_A, lerOfx(ofx), corrente);
    const pag = r.linhas.find((l) => l.tipo === "pagamento_fatura")!;
    expect(pag.contraparteId).toBe(cartao);
    await confirmarImportacao(ctx.db, USER_A, confirmar(r));
    const nov = await monthSummary(ctx.db, USER_A, "2026-11");
    // Pagar a fatura não é gasto: em novembro só entram as parcelas da fatura que vence nele
    expect(nov).toMatchObject({ despesasCents: nov.parcelasCents, receitasCents: 410000, transferidoCents: 56170 });
    const card = (await listCards(ctx.db, USER_A)).find((x) => x.id === cartao)!;
    expect(card.dividaCents).toBeGreaterThan(0);
  });

  it("desfazer remove o que a importação criou e permite importar de novo", async () => {
    const antes = (await listTransactions(ctx.db, USER_A, { accountId: vr })).length;
    const r = await prepararRevisao(ctx.db, USER_A, lerExtratoPluxee(pluxee));
    expect(r.linhas.every((l) => l.duplicada?.motivo === "ja_importada")).toBe(true);
    const { listBatches } = await import("@/server/imports");
    const lote = (await listBatches(ctx.db, USER_A)).find((b) => b.formato === "pluxee")!;
    expect(await desfazerImportacao(ctx.db, USER_A, lote.id)).toBe(2);
    expect((await listTransactions(ctx.db, USER_A, { accountId: vr })).length).toBe(antes - 2);
    const r2 = await prepararRevisao(ctx.db, USER_A, lerExtratoPluxee(pluxee));
    expect(r2.linhas.every((l) => l.incluir)).toBe(true);
  });

  it("isolamento: outro usuário não importa na minha conta nem usa minhas categorias", async () => {
    await expect(prepararRevisao(ctx.db, USER_B, lerExtratoPluxee(pluxee), vr)).rejects.toThrow("Conta não encontrada");
    const r = await prepararRevisao(ctx.db, USER_A, lerExtratoPluxee(pluxee));
    await expect(confirmarImportacao(ctx.db, USER_B, confirmar(r))).rejects.toThrow("Conta não encontrada");
    await createInstitution(ctx.db, USER_B, institutionInput.parse({ name: "Outro", kind: "beneficio" }));
    await expect(prepararRevisao(ctx.db, USER_B, lerExtratoPluxee(pluxee))).rejects.toThrow(/Cadastre a conta do VR/);
  });

  it("CSV do cartão Nubank: parcela antiga vira parcelamento na fatura certa e pagamento não vira receita", async () => {
    const { lerCsv } = await import("@/lib/import/bancos");
    const csv = "date,title,amount\n2026-12-29,Loja Csv Exemplo - Parcela 6/10,179.80\n2027-01-03,Pagamento recebido,-500.00\n2027-01-06,Padaria Csv,12.50";
    const r = await prepararRevisao(ctx.db, USER_A, lerCsv(csv), cartao);
    expect(r.linhas.find((l) => l.tipo === "pagamento_fatura")!.incluir).toBe(false);
    const res = await confirmarImportacao(ctx.db, USER_A, confirmar(r));
    expect(res).toMatchObject({ importados: 2, parcelamentos: 1 });
    const c = await commitments(ctx.db, USER_A, 12, "2027-01-10");
    const p = c.planos.find((x) => x.description === "Loja Csv Exemplo")!;
    expect(p).toMatchObject({ installments: 10, paidBefore: 5 });
    expect((await monthSummary(ctx.db, USER_A, "2027-01")).receitasCents).toBe(0);
  });
});
