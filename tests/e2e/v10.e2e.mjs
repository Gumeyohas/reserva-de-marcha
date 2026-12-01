// Ponta a ponta da v0.10: captura do Apple Pay pelo Atalho (chave, cartão ligado, repetição, chave errada)
// e resumo diário no Início. Uso: node tests/e2e/v10.e2e.mjs  (app rodando em APP_URL; ver tests/e2e/README.md). Dados fictícios.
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

const pg = new PGlite();
await migrate(drizzle(pg), { migrationsFolder: "./drizzle" });
const dbServer = new PGLiteSocketServer({ db: pg, port: Number(process.env.DB_PORT ?? 5434), maxConnections: 2 }); // a rota de exportação abre a sua própria conexão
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
  await page.locator("main [role=status][aria-live=polite]").waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
  await page.locator("main h1").first().waitFor();
  tempos.push([url, Date.now() - t]);
}
const foto = async (nome) => SHOTS && page.screenshot({ path: `${SHOTS}/${nome}.png`, fullPage: true });
const aviso = (texto) => page.locator("[role=status]", { hasText: texto }).first().waitFor({ timeout: 20000 });
let falhou = false;
try {
  await ir("/entrar");
  await page.fill("input[name=email]", "teste@exemplo.com");
  await page.fill("input[name=senha]", "senha-de-teste-123");
  await page.click("button:has-text('Entrar')");
  await page.waitForURL(/\/inicio/);

  await ir("/contas");
  await page.fill("section[aria-label='Nova conta'] input[name=name]", "Cartão Teste");
  await page.selectOption("select[name=institutionId]", { label: "XP Investimentos" });
  await page.selectOption("select[name=type]", "cartao_credito");
  await page.fill("input[name=creditLimit]", "5.000,00");
  await page.fill("input[name=closingDay]", "26");
  await page.fill("input[name=dueDay]", "5");
  await page.click("button:has-text('Adicionar conta')");
  await page.getByText("Conta criada").waitFor();
  ok("cartão criado");

  // Ajustes → Automação
  await ir("/ajustes");
  await page.getByRole("link", { name: /Apple Pay e resumo diário/ }).click();
  await page.waitForURL(/\/ajustes\/automacao/);
  await page.locator("main h1", { hasText: "Automação" }).waitFor();
  await page.getByRole("button", { name: "Criar chave" }).click();
  const chave = (await page.locator("code", { hasText: "Bearer rdm_" }).innerText()).trim();
  assert.match(chave, /^Bearer rdm_[A-Za-z0-9_-]{20,}$/);
  await page.locator("input[name=walletName]").first().fill("XP Visa Infinite");
  await page.getByRole("button", { name: "Salvar" }).first().click();
  await aviso("Cartão ligado");
  assert.match(await page.locator("main").innerText(), /\/api\/capturar/);
  await foto("automacao-desktop");
  ok("chave criada (mostrada uma vez) e cartão ligado ao nome da Carteira");

  // O Atalho chama a API
  const post = (corpo, auth = chave) => page.request.post(APP + "/api/capturar", { headers: { authorization: auth, "content-type": "application/json" }, data: corpo });
  let r = await post({ valor: "R$ 32,90", estabelecimento: "Padaria Exemplo", cartao: "XP Visa Infinite" });
  assert.equal(r.status(), 200, await r.text());
  let j = await r.json();
  assert.match(j.mensagem, /R\$\s*32,90 em Padaria Exemplo · Cartão Teste/);
  r = await post({ valor: "R$ 32,90", estabelecimento: "Padaria Exemplo", cartao: "XP Visa Infinite" });
  j = await r.json();
  assert.equal(j.duplicada, true);
  r = await post({ valor: "R$ 1,00", estabelecimento: "X", cartao: "Outro Cartão" });
  assert.equal(r.status(), 422);
  assert.match((await r.json()).mensagem, /"Outro Cartão" não está ligado/);
  r = await post({ valor: "R$ 1,00", estabelecimento: "X", cartao: "XP Visa Infinite" }, "Bearer rdm_chave_errada_aaaaaaaaaaaaaaaa");
  assert.equal(r.status(), 401);
  r = await page.request.post(APP + "/api/capturar", { headers: { authorization: chave }, data: "não é json" });
  assert.equal(r.status(), 400);
  ok("API: registra, não duplica, avisa cartão não ligado, recusa chave errada e corpo inválido");

  await ir("/movimentacoes?filtro=a-confirmar");
  await page.getByText("Padaria Exemplo").first().waitFor();
  ok("compra capturada aparece em Movimentações, a confirmar");

  // Resumo gerado agora e mostrado no Início
  await ir("/ajustes/automacao");
  await page.getByRole("button", { name: "Gerar e enviar agora" }).click();
  await aviso("Resumo gerado");
  await ir("/inicio");
  const resumo = await page.locator("section[aria-label='Resumo de hoje']").innerText();
  assert.match(resumo, /1 lançamento para conferir/);
  await foto("inicio-resumo-desktop");
  ok("resumo do dia no Início");

  // Notificações: o navegador de teste pode não ter push; a tela explica em vez de quebrar
  await ir("/ajustes/automacao");
  await page.waitForFunction(() => !document.body.innerText.includes("Verificando este aparelho"));
  assert.match(await page.locator("section[aria-label='Resumo diário']").innerText(), /Ligar notificações neste aparelho|não recebe notificações|bloqueadas/);
  ok("estado das notificações deste aparelho");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/ajustes/automacao", "/inicio"]) {
    await ir(url);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `rolagem lateral em ${url}`);
    await foto(url.slice(1).replace("/", "-") + "-v10-celular");
  }
  ok("celular sem rolagem lateral");
} catch (e) {
  falhou = true;
  console.error("FALHOU:", e.message);
  await page.screenshot({ path: "/tmp/v10-falha.png", fullPage: true }).catch(() => {});
} finally {
  console.log("tempos (ms): " + tempos.map(([u, t]) => `${u} ${t}`).join(" | "));
  await browser.close();
  fake.server.close();
  await dbServer.stop();
  process.exit(falhou ? 1 : 0);
}
