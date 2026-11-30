// Ponta a ponta da v0.7: layout no computador e no celular, benefícios/reembolsos e orçamento.
// Uso: node tests/e2e/v07.e2e.mjs  (app rodando em APP_URL; ver tests/e2e/README.md). SHOTS=pasta salva capturas.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { startFake } from "./fake-gotrue.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const APP = process.env.APP_URL ?? "http://localhost:3460";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const pg = new PGlite();
await migrate(drizzle(pg), { migrationsFolder: "./drizzle" });
const dbServer = new PGLiteSocketServer({ db: pg, port: Number(process.env.DB_PORT ?? 5434), maxConnections: 1 });
await dbServer.start();
const fake = startFake(Number(process.env.FAKE_PORT ?? 54329), "teste@exemplo.com");
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const ok = (m) => console.log("✓ " + m);
const tempos = [];
async function ir(url) {
  const t = Date.now();
  await page.goto(APP + url);
  // Espera a tela de verdade (o esqueleto de carregamento some)
  await page.locator("main [role=status][aria-live=polite]").waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
  await page.locator("main h1").first().waitFor();
  tempos.push([url, Date.now() - t]);
}
const foto = async (nome) => SHOTS && page.screenshot({ path: `${SHOTS}/${nome}.png`, fullPage: true });
const semRolagemHorizontal = (sel) => page.locator(sel).first().evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
let falhou = false;
try {
  await ir("/entrar");
  await page.fill("input[name=email]", "teste@exemplo.com");
  await page.fill("input[name=senha]", "senha-de-teste-123");
  await page.click("button:has-text('Entrar')");
  await page.waitForURL(/\/inicio/);

  // Computador: menu lateral visível, barra de baixo escondida
  assert.equal(await page.locator("aside nav[aria-label='Navegação principal']").isVisible(), true);
  assert.equal(await page.locator("nav.fixed[aria-label='Navegação principal']").isVisible(), false);
  const transicao = await page.locator("a.btn-primary").first().evaluate((el) => getComputedStyle(el).transitionDuration);
  assert.match(transicao, /0\.12s/);
  ok("computador: menu lateral, botões com animação");

  // Contas: saldo de hoje explicado
  async function conta(nome, instituicao, tipo, saldo) {
    await ir("/contas");
    await page.fill("section[aria-label='Nova conta'] input[name=name]", nome);
    await page.selectOption("select[name=institutionId]", { label: instituicao });
    await page.selectOption("select[name=type]", tipo);
    if (saldo) await page.fill("input[name=openingBalance]", saldo);
    await page.click("button:has-text('Adicionar conta')");
    await page.getByText("Conta criada").waitFor();
  }
  await ir("/contas");
  await page.getByText(/Saldo de hoje \(\d\d\/\d\d\)/).waitFor();
  await page.getByText("O valor que aparece hoje no app do banco").waitFor();
  await page.click("button:has-text('Saldo de outro dia?')");
  await page.getByLabel("Esse saldo era de qual dia?").waitFor();
  await conta("Bradesco", "Bradesco", "salario", "3.000,00");
  await conta("VR", "Pluxee", "vale_refeicao", "500,00");
  // Editar o saldo de uma conta já criada
  await page.locator("summary", { hasText: "VR" }).click();
  await page.locator("details[open] input[name=balance]").fill("640,27");
  await page.click("details[open] button:has-text('Salvar alterações')");
  await page.getByText("Conta atualizada").waitFor();
  await page.locator("summary", { hasText: "VR" }).getByText("R$ 640,27").waitFor();
  await page.locator("summary", { hasText: "VR" }).click();
  await conta("Conta do pai", "Bradesco", "terceiros", "5.000,00");
  await page.getByRole("heading", { name: "Contas de outras pessoas" }).waitFor();
  // Dinheiro livre continua só com o Bradesco (3.000)
  assert.match(await page.locator("section[aria-label='Totais']").innerText(), /Dinheiro livre\s*R\$\s*3\.000,00/);
  await foto("contas-desktop");
  ok("contas: saldo de hoje com explicação, data opcional e edição do saldo");

  async function despesa(desc, valor, categoria, extra = {}) {
    await ir("/movimentacoes/nova");
    await page.selectOption("select[name=accountId]", { label: "Bradesco · Bradesco" });
    await page.fill("input[name=amount]", valor);
    await page.fill("input[name=description]", desc);
    await page.fill("input[name=date]", hoje);
    await page.selectOption("select[name=categoryId]", { label: categoria });
    for (const [k, v] of Object.entries(extra)) await page.selectOption(`select[name=${k}]`, v);
    await page.click("button:has-text('Salvar lançamento')");
    await page.waitForURL(/\/movimentacoes\?mes=/);
  }
  await despesa("Consulta dermatologista", "450,00", "Consultas");
  await despesa("Mercado", "420,00", "Supermercado");
  await despesa("Conta de luz", "100,00", "Contas da casa", { status: "pendente" });

  // Movimentações: filtros sem arrastar, tabela com colunas
  await ir("/movimentacoes");
  assert.equal(await semRolagemHorizontal("[aria-label='Filtrar lançamentos']"), true);
  assert.equal(await page.getByRole("link", { name: /Sem data/ }).isVisible(), true);
  assert.equal(await page.getByText("Categoria", { exact: true }).first().isVisible(), true);
  await foto("movimentacoes-desktop");
  ok("movimentações: filtros quebram linha, tabela no computador");

  // Benefícios: pedido → enviado → recebido
  await ir("/beneficios");
  const semPedido = page.locator("section[aria-label='Despesas de saúde sem pedido']");
  await semPedido.getByText("Consulta dermatologista").waitFor();
  await semPedido.locator("input[name=eligible]").fill("400,00");
  await semPedido.getByRole("button", { name: "Pedir reembolso" }).click();
  await page.getByText("Falta enviar ao RH").waitFor();
  await page.getByRole("button", { name: "Marcar enviado" }).click();
  await page.getByText("Enviado, aguardando").waitFor();
  await page.getByText(/Previsão:/).waitFor();
  await foto("beneficios-desktop");
  await page.getByRole("button", { name: "Registrar recebimento" }).click();
  await page.getByText("Reembolso recebido: a despesa foi compensada").waitFor();
  await page.getByText(/^Recebido R\$/).waitFor();
  ok("benefícios: pedido, envio ao RH com previsão e recebimento");

  // O reembolso compensa a despesa: 450 + 420 + 100 (pendente conta no mês) − 400 = 570; receita continua 0
  await ir("/movimentacoes");
  const resumo = page.locator("section[aria-label='Resumo do mês']");
  assert.match(await resumo.innerText(), /Despesas\s*R\$\s*570,00/);
  assert.match(await resumo.innerText(), /Entradas\s*R\$\s*0,00/);
  await page.getByText("Compensa a despesa, não é receita").first().waitFor();
  ok("reembolso abate a despesa e não vira receita");

  // Orçamento
  await ir("/orcamento");
  await page.getByLabel("Limite mensal de Supermercado").fill("500,00");
  await page.getByRole("button", { name: "Salvar limite de Supermercado" }).click();
  await page.getByText("Limite salvo").waitFor();
  await page.getByText(/Supermercado está perto do limite \(84%\)/).waitFor();
  const fim = await page.locator("section[aria-label='Saldo projetado']").innerText();
  // livre hoje: 3.000 − 450 − 420 + 400 = 2.530; previsto −100 → 2.430
  assert.match(fim, /R\$\s*2\.430,00/);
  assert.match(await page.locator("section[aria-label='Poupança']").innerText(), /R\$\s*760,00/);
  await foto("orcamento-desktop");
  ok("orçamento: limite, alerta em 84%, saldo projetado e poupança possível");

  await ir("/inicio");
  await page.getByText(/Supermercado em 84%/).waitFor();
  await page.getByText("Reembolso: Consulta dermatologista").waitFor();
  await foto("inicio-desktop");
  ok("início: alerta do orçamento e reembolso nos últimos lançamentos");

  // Celular
  await page.setViewportSize({ width: 390, height: 844 });
  await ir("/movimentacoes");
  assert.equal(await page.locator("nav.fixed[aria-label='Navegação principal']").isVisible(), true);
  assert.equal(await page.locator("aside").first().isVisible(), false);
  assert.equal(await semRolagemHorizontal("[aria-label='Filtrar lançamentos']"), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await foto("movimentacoes-celular");
  for (const url of ["/inicio", "/orcamento", "/beneficios", "/contas"]) {
    await ir(url);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `rolagem lateral em ${url}`);
    await foto(url.slice(1) + "-celular");
  }
  await ir("/mais");
  await page.getByRole("link", { name: "Contas" }).waitFor();
  await page.getByRole("button", { name: "Sair" }).waitFor();
  ok("celular: barra de baixo, sem rolagem lateral em nenhuma tela, tela Mais");
} catch (e) {
  falhou = true;
  console.error("FALHOU:", e.message);
  await page.screenshot({ path: "/tmp/v07-falha.png", fullPage: true }).catch(() => {});
} finally {
  console.log("tempos (ms): " + tempos.map(([u, t]) => `${u} ${t}`).join(" | "));
  await browser.close();
  fake.server.close();
  await dbServer.stop();
  process.exit(falhou ? 1 : 0);
}
