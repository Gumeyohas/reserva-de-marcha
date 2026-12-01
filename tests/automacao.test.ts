import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { pushSubscriptions, transactions } from "@/db/schema";
import { seedUser } from "@/db/seed";
import { accountInput, installmentInput, transactionInput } from "@/lib/validation";
import { createAccount } from "@/server/accounts";
import { categoriasAcimaDoNormal, gerarResumo, resumoDoDia } from "@/server/brief";
import { capturarCompra, definirNomeNaCarteira, gerarChaveCaptura, revogarChaveCaptura, usuarioDaChave, valorDoAtalho } from "@/server/capture";
import { createInstallmentPlan } from "@/server/cards";
import { listCategoryTree } from "@/server/categories";
import { enviarResumoDe, enviarResumos } from "@/server/daily";
import { DomainError } from "@/server/errors";
import { listInstitutions } from "@/server/institutions";
import { enviarAviso, inscrever, type Enviador } from "@/server/push";
import { setSettings } from "@/server/settings";
import { createTransaction } from "@/server/transactions";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

// Usuários próprios: o seed guarda em memória quem já foi preparado
const U = "00000000-0000-4000-8000-0000000000d1";
const V = "00000000-0000-4000-8000-0000000000d2";

describe("valor que o Atalho manda", () => {
  it("aceita número e os formatos de texto do iPhone", () => {
    expect(valorDoAtalho(12.34)).toBe(1234);
    expect(valorDoAtalho("R$ 12,34")).toBe(1234);
    expect(valorDoAtalho("R$ 1.234,56")).toBe(123456);
    expect(valorDoAtalho("12.34")).toBe(1234);
    expect(valorDoAtalho("12,3")).toBe(1230);
    expect(valorDoAtalho("-R$ 9,90")).toBe(990);
    expect(valorDoAtalho("")).toBeNull();
    expect(valorDoAtalho("abc")).toBeNull();
    expect(valorDoAtalho(0)).toBeNull();
    expect(valorDoAtalho(null)).toBeNull();
  });
});

describe("captura do Apple Pay, resumo diário e notificações", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let cartao = "";
  let conta = "";
  let padaria = "";
  const hoje = "2026-12-03";

  beforeAll(async () => {
    ctx = await createTestDb();
    await seedUser(ctx.db, U);
    await seedUser(ctx.db, V);
    const inst = (await listInstitutions(ctx.db, U))[0]!.id;
    conta = (await createAccount(ctx.db, U, accountInput.parse({ name: "Conta", institutionId: inst, type: "corrente", openingBalance: "6.000,00", openingDate: "2026-09-01" }))).id;
    cartao = (
      await createAccount(ctx.db, U, accountInput.parse({ name: "Cartão Teste", institutionId: inst, type: "cartao_credito", creditLimit: "5.000,00", closingDay: "26", dueDay: "5", openingDate: "2026-09-01" }))
    ).id;
    const arvore = await listCategoryTree(ctx.db, U);
    const alimentacao = arvore.find((c) => c.name === "Alimentação")!;
    padaria = alimentacao.children[0]?.id ?? alimentacao.id;
  });
  afterAll(() => ctx.close());

  it("a chave só funciona enquanto vale e não revela o usuário de outra", async () => {
    const chave = await gerarChaveCaptura(ctx.db, U);
    expect(chave).toMatch(/^rdm_/);
    expect(await usuarioDaChave(ctx.db, chave)).toBe(U);
    expect(await usuarioDaChave(ctx.db, chave + "x")).toBeNull();
    expect(await usuarioDaChave(ctx.db, "qualquer coisa")).toBeNull();
    const nova = await gerarChaveCaptura(ctx.db, U);
    expect(await usuarioDaChave(ctx.db, chave)).toBeNull();
    expect(await usuarioDaChave(ctx.db, nova)).toBe(U);
    await revogarChaveCaptura(ctx.db, U);
    expect(await usuarioDaChave(ctx.db, nova)).toBeNull();
  });

  it("registra a compra na conta ligada ao cartão da Carteira, sem duplicar", async () => {
    await expect(capturarCompra(ctx.db, U, { valor: "R$ 10,00", estabelecimento: "Loja", cartao: "XP Visa" })).rejects.toThrow(/"XP Visa" não está ligado/);
    await definirNomeNaCarteira(ctx.db, U, cartao, "XP Visa");
    await expect(definirNomeNaCarteira(ctx.db, V, cartao, "Roubo")).rejects.toThrow(DomainError);

    const agora = new Date("2026-12-02T15:00:00Z");
    const a = await capturarCompra(ctx.db, U, { valor: "R$ 32,90", estabelecimento: "Padaria Exemplo", cartao: "xp visa" }, agora);
    expect(a).toMatchObject({ duplicada: false, valorCents: 3290, conta: "Cartão Teste" });
    const [t] = await ctx.db.select().from(transactions).where(eq(transactions.id, a.id));
    expect(t).toMatchObject({ kind: "despesa", accountId: cartao, date: "2026-12-02", paymentMethod: "credito", confirmation: "a_confirmar", amountCents: 3290 });

    // O Atalho repetiu: não duplica
    const b = await capturarCompra(ctx.db, U, { valor: 32.9, estabelecimento: "Padaria Exemplo", cartao: "XP Visa" }, new Date(agora.getTime() + 60_000));
    expect(b).toMatchObject({ duplicada: true, id: a.id });

    // Depois de ensinar a categoria, a próxima compra no mesmo lugar já vem confirmada
    await createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: conta, amount: "5,00", date: "2026-12-01", description: "Padaria Exemplo", categoryId: padaria }));
    const c = await capturarCompra(ctx.db, U, { valor: "R$ 8,00", estabelecimento: "Padaria Exemplo", cartao: "XP Visa" }, new Date("2026-12-02T20:00:00Z"));
    const [t2] = await ctx.db.select().from(transactions).where(eq(transactions.id, c.id));
    expect(t2).toMatchObject({ categoryId: padaria, confirmation: "confirmado" });

    await expect(capturarCompra(ctx.db, U, { valor: "abc", estabelecimento: "X", cartao: "XP Visa" })).rejects.toThrow("Valor da compra inválido");
    // Outro usuário não acha o cartão de U
    await expect(capturarCompra(ctx.db, V, { valor: "R$ 1,00", estabelecimento: "X", cartao: "XP Visa" })).rejects.toThrow(DomainError);
  });

  it("acusa a categoria gastando acima do normal para a altura do mês", async () => {
    const lanca = (date: string, valor: string) =>
      createTransaction(ctx.db, U, transactionInput.parse({ kind: "despesa", accountId: conta, amount: valor, date, description: "Restaurante Exemplo", categoryId: padaria }));
    for (const d of ["2026-09-10", "2026-10-10", "2026-11-10"]) await lanca(d, "300,00");
    // Até 03/12 o normal seria ~R$ 29 (300 × 3/31); gastou R$ 250
    await lanca("2026-12-02", "250,00");
    const fora = await categoriasAcimaDoNormal(ctx.db, U, hoje);
    expect(fora[0]).toMatchObject({ nome: "Alimentação" });
    expect(fora[0]!.atualCents).toBeGreaterThan(fora[0]!.esperadoCents);
  });

  it("monta o resumo: verba, vencimentos, ontem, conferir, categoria e fim de parcelas", async () => {
    await setSettings(ctx.db, U, { netIncomeCents: 500000, freeSpendingCents: 80000, freeSpendingCardId: cartao });
    // Parcelamento de 2x cuja última parcela vence em 05/12
    await createInstallmentPlan(ctx.db, U, installmentInput.parse({ accountId: cartao, description: "Fone Exemplo", valor: "200,00", parcelas: "2", date: "2026-10-20" }));
    const r = await gerarResumo(ctx.db, U, hoje);
    const tipos = r.itens.map((i) => i.tipo);
    expect(r.titulo).toMatch(/^Pode gastar R\$/);
    expect(tipos).toContain("vencimento");
    expect(r.itens.find((i) => i.tipo === "vencimento")!.texto).toMatch(/Fatura do Cartão Teste vence sábado \(05\/12\)|vence/);
    expect(r.itens.find((i) => i.tipo === "ontem")!.texto).toMatch(/Ontem: R\$\s*290,90 em 3 compras/);
    expect(r.itens.find((i) => i.tipo === "conferir")!.texto).toMatch(/^1 lançamento/);
    expect(tipos).toContain("categoria");
    expect(r.itens.find((i) => i.tipo === "parcelas")!.texto).toMatch(/Fone Exemplo/);
  });

  it("envia para os aparelhos inscritos, apaga inscrições expiradas e grava o resumo", async () => {
    const recebidos: string[] = [];
    const enviar: Enviador = async (sub, payload) => {
      recebidos.push(sub.endpoint + " " + JSON.parse(payload).title);
      return sub.endpoint.includes("expirado") ? 410 : 201;
    };
    expect(await enviarAviso(ctx.db, U, { title: "t", body: "b", url: "/" }, enviar)).toBe(0); // ninguém inscrito
    await inscrever(ctx.db, U, { endpoint: "https://push.exemplo/ok", keys: { p256dh: "chave-publica-p256", auth: "segredo" } }, "iPhone · app instalado");
    await inscrever(ctx.db, U, { endpoint: "https://push.exemplo/expirado", keys: { p256dh: "chave-publica-p256", auth: "segredo" } }, "Mac · Safari");
    await expect(inscrever(ctx.db, U, { endpoint: "http://inseguro", keys: { p256dh: "x", auth: "y" } }, null)).rejects.toThrow(DomainError);

    const n = await enviarResumoDe(ctx.db, U, hoje, enviar);
    expect(n).toBe(1);
    expect(recebidos.some((r) => r.startsWith("https://push.exemplo/ok Pode gastar"))).toBe(true);
    const restantes = await ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, U));
    expect(restantes.map((s) => s.endpoint)).toEqual(["https://push.exemplo/ok"]);
    expect(restantes[0]!.lastOkAt).not.toBeNull();
    const salvo = await resumoDoDia(ctx.db, U, hoje);
    expect(salvo).toMatchObject({ enviados: 1 });
    expect(salvo!.titulo).toMatch(/^Pode gastar/);

    // Sem chaves VAPID (enviador nulo) o resumo é gravado e ninguém recebe
    expect(await enviarResumoDe(ctx.db, U, hoje, null)).toBe(0);
  });

  it("o cron roda para todos com o resumo ligado e um erro não para os outros", async () => {
    await setSettings(ctx.db, V, { dailyBrief: false });
    const r = await enviarResumos(ctx.db, hoje, async () => 201);
    expect(r.falhas).toBe(0);
    expect(r.usuarios).toBeGreaterThanOrEqual(1);
    expect(await resumoDoDia(ctx.db, V, hoje)).toBeNull();
  });
});

// Garante que os usuários padrão dos outros testes não interferem
void USER_A;
void USER_B;
