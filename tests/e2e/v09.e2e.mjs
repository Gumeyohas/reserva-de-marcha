// Ponta a ponta da v0.9: reserva, compromissos, verba de gastos livres, planejamento, simulador,
// eventos com valor desconhecido, respostas no Início, exportação e telas novas no celular.
// Uso: node tests/e2e/v09.e2e.mjs  (app rodando em APP_URL; ver tests/e2e/README.md). Dados fictícios.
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

  // Contas: corrente com saldo e cartão que fecha 26 e vence 5
  await ir("/contas");
  await page.fill("section[aria-label='Nova conta'] input[name=name]", "Banco");
  await page.selectOption("select[name=institutionId]", { label: "Bradesco" });
  await page.selectOption("select[name=type]", "corrente");
  await page.fill("input[name=openingBalance]", "5.000,00");
  await page.click("button:has-text('Adicionar conta')");
  await page.getByText("Conta criada").waitFor();
  await ir("/contas");
  await page.fill("section[aria-label='Nova conta'] input[name=name]", "Cartão Teste");
  await page.selectOption("select[name=institutionId]", { label: "XP Investimentos" });
  await page.selectOption("select[name=type]", "cartao_credito");
  await page.fill("input[name=creditLimit]", "8.000,00");
  await page.fill("input[name=closingDay]", "26");
  await page.fill("input[name=dueDay]", "5");
  await page.click("button:has-text('Adicionar conta')");
  await page.getByText("Conta criada").waitFor();
  ok("contas: corrente e cartão (fecha 26, vence 5)");

  // Reserva: criar e guardar
  await ir("/reserva");
  await page.getByText("Nova reserva").click();
  await page.fill("input[name=meta]", "6.000,00");
  await page.getByRole("button", { name: "Criar" }).click();
  await aviso("Reserva criada");
  await page.getByText("Guardar ou usar").click();
  await page.fill("details[open] input[name=valor]", "2.000,00");
  await page.fill("details[open] input[name=reason]", "Valor inicial");
  await page.getByRole("button", { name: "Registrar" }).click();
  await aviso("Valor guardado");
  await ir("/reserva");
  assert.match(await page.locator("section[aria-label='Reserva protegida']").innerText(), /R\$\s*2\.000,00[\s\S]*Livre de verdade\s*R\$\s*3\.000,00/);
  // Usar mais do que tem é recusado
  await page.getByText("Guardar ou usar").click();
  await page.selectOption("details[open] select[name=sentido]", "usar");
  await page.fill("details[open] input[name=valor]", "9.000,00");
  await page.fill("details[open] input[name=reason]", "Teste");
  await page.getByRole("button", { name: "Registrar" }).click();
  await page.getByText("A reserva não tem esse valor").waitFor();
  await foto("reserva-desktop");
  ok("reserva: guardar, livre de verdade e uso acima do saldo recusado");

  // Planejamento: compromisso e verba
  await ir("/planejamento");
  assert.equal(await page.locator("section[aria-label='Mês a mês'] ol > li").count(), 12);
  await page.getByText("Novo compromisso").click();
  const comp = page.locator("details[open]").filter({ has: page.locator("input[name=description]") });
  await comp.locator("input[name=description]").fill("Academia");
  await comp.locator("input[name=valor]").fill("120,00");
  await comp.locator("select[name=accountId]").selectOption({ label: "Cartão Teste" });
  await comp.getByRole("button", { name: "Salvar compromisso" }).click();
  await aviso("Compromisso salvo");
  await page.locator("#compromissos ul li").getByText("Academia", { exact: true }).waitFor();
  // Sugestão por cartão (os valores mudam com a data de hoje: a projeção cobre 12 meses a partir dela).
  // R$ 5.000 em conta e R$ 2.000 de reserva: sem renda e com a academia em cada fatura, sobra pouco por mês.
  const valoresDoCartao = async () => {
    const t = await page.locator("section[aria-label='Quanto posso gastar'] tbody tr", { hasText: "Cartão Teste" }).innerText();
    const v = [...t.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map((m) => Number(m[1].replace(/\./g, "").replace(",", ".")));
    return { unico: v[0], fixa: v[1] };
  };
  const sem = await valoresDoCartao();
  assert.ok(sem.fixa >= 100 && sem.fixa <= 250 && sem.unico > sem.fixa, JSON.stringify(sem));
  // Aceitando usar R$ 1.000 da reserva, os dois valores sobem
  await page.fill("input[name=usarReserva]", "1.000,00");
  await page.getByRole("button", { name: "Calcular" }).click();
  await page.waitForURL(/usarReserva=/);
  const com = await valoresDoCartao();
  assert.ok(com.unico >= sem.unico + 900 && com.fixa > sem.fixa, JSON.stringify({ sem, com }));
  await page.fill("section[aria-label='Quanto posso gastar'] input[name=valor]", "800,00");
  await page.selectOption("section[aria-label='Quanto posso gastar'] select[name=cardId]", { label: "Cartão Teste" });
  await page.getByRole("button", { name: "Salvar verba" }).click();
  await aviso("Verba salva");
  await ir("/planejamento");
  assert.match(await page.locator("section[aria-label='Verba de gastos livres']").innerText(), /R\$\s*800,00/);
  // O detalhe de um mês futuro mostra a verba e o compromisso dentro da fatura
  await page.locator("section[aria-label='Mês a mês'] ol > li").nth(2).locator("summary").first().click();
  await page.locator("section[aria-label='Mês a mês'] details[open]").getByText(/Fatura Cartão Teste/).first().click();
  await page.locator("section[aria-label='Mês a mês'] details[open]").getByText(/Verba de gastos livres/).first().waitFor();
  await foto("planejamento-desktop");
  ok("planejamento: 12 meses, compromisso no cartão e verba na fatura projetada");

  // Cenários trocam pela URL
  await page.getByRole("link", { name: "Conservador" }).click();
  await page.waitForURL(/cenario=conservador/);
  ok("cenários: troca para conservador");

  // Simulador: nada é gravado até registrar
  await ir("/simulador");
  await page.fill("input[name=descricao]", "Fone");
  await page.fill("input[name=valor]", "600,00");
  await page.selectOption("select[name=conta]", { label: "Cartão Teste" });
  await page.fill("input[name=parcelas]", "1,3");
  await page.getByRole("button", { name: "Simular" }).click();
  await page.locator("section[aria-label='Recomendação']").waitFor();
  const linhas = page.locator("section[aria-label='Comparação'] tbody tr");
  assert.equal(await linhas.count(), 2);
  assert.match(await linhas.nth(1).innerText(), /3x\s*R\$\s*200,00/);
  await foto("simulador-desktop");
  await page.getByRole("button", { name: "Registrar compra em 3x" }).click();
  await aviso("Compra registrada");
  await ir("/cartoes");
  await page.getByText("Fone").first().waitFor();
  ok("simulador: compara à vista e 3x, registra a compra parcelada só ao confirmar");

  // Eventos: item sem valor, simulação e definição do valor
  await ir("/eventos");
  await page.fill("input[name=name]", "Viagem");
  await page.fill("input[name=orcamento]", "3.000,00");
  await page.getByRole("button", { name: "Criar evento" }).click();
  await aviso("Evento criado");
  await page.getByText("Adicionar item").click();
  await page.fill("details[open] input[name=description]", "Hospedagem");
  await page.selectOption("details[open] select[name=accountId]", { label: "Banco" });
  await page.fill("details[open] input[name=paidBy]", "");
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await aviso("Item salvo");
  await ir("/eventos");
  await page.getByText("Valor a definir").waitFor();
  await page.getByRole("link", { name: "R$ 2.000" }).click();
  await page.getByText(/Simulação:/).waitFor();
  await page.locator("input[aria-label=Valor]").fill("1.500,00");
  await page.getByRole("button", { name: "Definir" }).click();
  await aviso("Valor atualizado");
  await ir("/eventos");
  assert.match(await page.locator("section[aria-label='Viagem']").innerText(), /Você vai gastar\s*R\$\s*1\.500,00/);
  await foto("eventos-desktop");
  ok("eventos: valor desconhecido, simulação de 2 mil e valor definido");

  // Início: respostas do planejamento (a 1ª parcela do fone, R$ 200, já usa a verba)
  await ir("/inicio");
  const olhada = await page.locator("section[aria-label='Planejamento em uma olhada']").innerText();
  assert.match(olhada, /Ainda pode gastar no cartão\s*R\$\s*600,00/);
  assert.match(olhada, /Reserva\s*R\$\s*2\.000,00/);
  assert.match(olhada, /Fim das parcelas/);
  await foto("inicio-v09-desktop");
  ok("início: quanto ainda pode gastar, reserva, mês apertado, vencimento e parcelas");

  // Exportação
  const json = await page.request.get(APP + "/api/exportar?formato=json");
  assert.equal(json.status(), 200, await json.text().catch(() => ""));
  const dados = await json.json();
  assert.ok(dados.tabelas.transactions.length >= 1);
  assert.ok(dados.tabelas.commitments.length === 1);
  const csv = await page.request.get(APP + "/api/exportar?formato=csv");
  assert.match(csv.headers()["content-type"], /text\/csv/);
  assert.match(await csv.text(), /Fone/);
  ok("exportação: backup JSON e lançamentos em CSV");

  // Celular: barra com Planejar e telas novas sem rolagem lateral
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/planejamento", "/simulador", "/eventos", "/reserva", "/inicio"]) {
    await ir(url);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `rolagem lateral em ${url}`);
    await foto(url.slice(1) + "-v09-celular");
  }
  await page.locator("nav.fixed[aria-label='Navegação principal']").getByRole("link", { name: "Planejar" }).waitFor();
  ok("celular: barra com Planejar, telas novas sem rolagem lateral");
} catch (e) {
  falhou = true;
  console.error("FALHOU:", e.message);
  await page.screenshot({ path: "/tmp/v09-falha.png", fullPage: true }).catch(() => {});
} finally {
  console.log("tempos (ms): " + tempos.map(([u, t]) => `${u} ${t}`).join(" | "));
  await browser.close();
  fake.server.close();
  await dbServer.stop();
  process.exit(falhou ? 1 : 0);
}
