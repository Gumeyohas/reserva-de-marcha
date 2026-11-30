// Teste de ponta a ponta da importação, pela interface, com banco Postgres local (PGlite) e Auth falso.
// Uso: node tests/e2e/importar.e2e.mjs  (app rodando em APP_URL; ver tests/e2e/README.md)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { startFake } from "./fake-gotrue.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const APP = process.env.APP_URL ?? "http://localhost:3460";
const FATURA = process.env.FATURA_PDF ?? "/tmp/fatura-ficticia.pdf";
const PLUXEE = process.env.PLUXEE_PDF ?? "/tmp/pluxee-ficticio.pdf";

const pg = new PGlite();
await migrate(drizzle(pg), { migrationsFolder: "./drizzle" });
const dbServer = new PGLiteSocketServer({ db: pg, port: Number(process.env.DB_PORT ?? 5434), maxConnections: 1 });
await dbServer.start();
const fake = startFake(Number(process.env.FAKE_PORT ?? 54329), "teste@exemplo.com");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const ok = (m) => console.log("✓ " + m);
const tempos = [];
async function ir(url) {
  const t = Date.now();
  await page.goto(APP + url);
  tempos.push([url, Date.now() - t]);
}
let falhou = false;
try {
  // Login
  await ir("/entrar");
  await page.fill("input[name=email]", "teste@exemplo.com");
  await page.fill("input[name=senha]", "senha-de-teste-123");
  await page.click("button:has-text('Entrar')");
  await page.waitForURL(/\/inicio/);
  ok("login");

  // Contas: cartão Nubank, VR Pluxee, Bradesco
  async function conta(nome, instituicao, tipo, extra = {}) {
    await ir("/contas");
    await page.fill("section[aria-label='Nova conta'] input[name=name]", nome);
    await page.selectOption("select[name=institutionId]", { label: instituicao });
    await page.selectOption("select[name=type]", tipo);
    for (const [k, v] of Object.entries(extra)) await page.fill(`input[name=${k}]`, v);
    await page.click("button:has-text('Adicionar conta')");
    await page.getByText("Conta criada").waitFor();
  }
  await conta("Cartão Nubank", "Nubank", "cartao_credito", { closingDay: "29", dueDay: "5", creditLimit: "10.000,00" });
  await conta("VR", "Pluxee", "vale_refeicao");
  await conta("Bradesco", "Bradesco", "corrente", { openingBalance: "2.000,00" });
  ok("contas criadas pela tela");

  // Lançamento feito à mão que também está na fatura
  await ir("/movimentacoes/nova");
  await page.selectOption("select[name=accountId]", { label: "Cartão Nubank · Nubank" });
  await page.fill("input[name=amount]", "100,00");
  await page.fill("input[name=description]", "McDonalds");
  await page.fill("input[name=date]", "2026-10-12");
  await page.click("button:has-text('Salvar lançamento')");
  await page.waitForURL(/\/movimentacoes\?mes=2026-10/);
  ok("lançamento manual");

  // Importar a fatura
  await ir("/importar");
  await page.setInputFiles("input[name=arquivo]", FATURA);
  await page.click("button:has-text('Ler arquivo')");
  await page.getByText("Fatura do cartão Nubank").waitFor({ timeout: 20000 });
  await page.getByText(/Parece o lançamento "McDonalds"/).waitFor();
  if (process.env.PRINT) await page.screenshot({ path: process.env.PRINT, fullPage: true });
  const botao = page.locator("button", { hasText: /^Importar \d+/ });
  assert.match(await botao.innerText(), /^Importar 7 ·/);
  await botao.click();
  await page.getByText("Importação concluída").waitFor({ timeout: 20000 });
  await page.getByText(/7 lançamento\(s\) importado\(s\), sendo 2 parcelamento\(s\)/).waitFor();
  ok("fatura importada: 7 lançamentos, 2 parcelamentos, duplicata do manual ficou de fora");

  // Mesmo arquivo de novo: nada para importar
  await page.click("button:has-text('Importar outro')");
  await page.setInputFiles("input[name=arquivo]", FATURA);
  await page.click("button:has-text('Ler arquivo')");
  await page.getByText("Fatura do cartão Nubank").waitFor({ timeout: 20000 });
  assert.match(await page.locator("button", { hasText: /^Importar \d+/ }).innerText(), /^Importar 0 ·/);
  assert.equal(await page.locator("button", { hasText: /^Importar 0/ }).isDisabled(), true);
  ok("reimportar a mesma fatura não duplica");
  await page.click("button:has-text('Cancelar')");

  // Pluxee com ajuste de saldo
  await page.setInputFiles("input[name=arquivo]", PLUXEE);
  await page.click("button:has-text('Ler arquivo')");
  await page.getByText("Extrato Pluxee (VR)").waitFor({ timeout: 20000 });
  await page.getByText(/Deixar o saldo igual ao do extrato \(R\$ 640,27\)/).waitFor();
  await page.locator("button", { hasText: /^Importar 2/ }).click();
  await page.getByText("Importação concluída").waitFor({ timeout: 20000 });
  await ir("/contas");
  await page.locator("li", { hasText: "VR" }).getByText("R$ 640,27").waitFor();
  ok("extrato Pluxee importado e saldo do VR igual ao do extrato (R$ 640,27)");

  // Fatura no app mostra as parcelas
  await ir("/cartoes");
  await page.getByText(/Cartão Nubank · fatura/).click();
  await page.waitForURL(/\/cartoes\//);
  const url = page.url().split("?")[0];
  await page.goto(`${url}?fatura=2026-10`);
  await page.getByText("4/10").waitFor();
  await page.getByText("1/2").waitFor();
  await ir("/cartoes");
  await page.getByText("Zp *Loja Exemplo").waitFor();
  ok("fatura de outubro com as parcelas 4/10 e 1/2; parcelamento em Cartões");

  // Desfazer a importação do VR
  await ir("/importar");
  const linhaPluxee = page.locator("li", { hasText: "pluxee-ficticio.pdf" });
  await linhaPluxee.getByText("Desfazer").click();
  await linhaPluxee.getByRole("button", { name: "Confirmar" }).click();
  await page.locator("li", { hasText: "pluxee-ficticio.pdf" }).getByText("0 ativo(s)").waitFor();
  ok("desfazer importação");

  // Início abre com os dados
  await ir("/inicio");
  await page.getByRole("heading", { name: "Este mês" }).waitFor();
  ok("Início carrega");
} catch (e) {
  falhou = true;
  console.error("✗", e.message.split("\n")[0]);
  await page.screenshot({ path: "/tmp/e2e-falha.png", fullPage: true }).catch(() => {});
} finally {
  console.log("tempos (ms):", tempos.map(([u, t]) => `${u} ${t}`).join(" | "));
  await browser.close();
  fake.server.close();
  await dbServer.stop();
  await pg.close();
  process.exit(falhou ? 1 : 0);
}
