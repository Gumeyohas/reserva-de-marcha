// Teste de ponta a ponta do "Esqueci minha senha" no navegador (Playwright + Auth falso).
// Uso: node tests/e2e/reset-senha.e2e.mjs  (com o app rodando em APP_URL, ligado ao Auth falso em FAKE_PORT)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
// Playwright pode estar instalado globalmente (NODE_PATH); createRequire respeita isso
const { chromium } = createRequire(import.meta.url)("playwright");
import { startFake } from "./fake-gotrue.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3459";
const fake = startFake(Number(process.env.FAKE_PORT ?? 54329), "teste@exemplo.com");
const browser = await chromium.launch();
const ok = (m) => console.log("✓ " + m);
let falhou = false;
try {
  // 1. Pedido do link: usa fluxo implícito e aponta para /auth/recuperar
  {
    const page = await browser.newPage();
    await page.goto(`${APP}/entrar/esqueci`);
    await page.fill("input[name=email]", "teste@exemplo.com");
    await page.click("button");
    await page.getByText("Se este e-mail tiver acesso").waitFor();
    assert.equal(fake.state.recover.length, 1);
    const r = fake.state.recover[0];
    assert.match(r.query.redirect_to, /\/auth\/recuperar$/);
    assert.ok(!r.body.code_challenge, "não deve usar PKCE (exige o mesmo navegador)");
    ok("pedido do link: fluxo implícito, destino /auth/recuperar");
    await page.close();
  }
  // 2. Link aberto em OUTRO navegador (contexto novo, sem cookies) → tela de nova senha → salvar
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const s = fake.novoToken();
    await page.goto(`${APP}/auth/recuperar#access_token=${s.access_token}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=recovery`);
    await page.waitForURL(`${APP}/redefinir-senha`);
    await page.getByText("Crie uma senha nova").waitFor();
    ok("link aberto em outro navegador leva à tela de nova senha");
    await page.fill("input[name=senha]", "relogio2026novo");
    await page.fill("input[name=confirmacao]", "relogio2026novo");
    await page.click("button");
    await page.waitForURL(/\/inicio\?senha=ok/);
    assert.deepEqual(fake.state.senhas, ["relogio2026novo"]);
    ok("nova senha enviada ao Supabase e volta ao Início");
    await ctx.close();
  }
  // 3. Supabase caiu na Site URL (endereço fora da lista): a raiz/login repassa a sessão
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const s = fake.novoToken();
    await page.goto(`${APP}/#access_token=${s.access_token}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=recovery`);
    await page.waitForURL(`${APP}/redefinir-senha`);
    ok("link que cai na Site URL também chega à tela de nova senha");
    await ctx.close();
  }
  // 4. Link expirado/já usado: mensagem clara e botão para pedir outro
  {
    const page = await browser.newPage();
    await page.goto(`${APP}/entrar#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
    await page.waitForURL(`${APP}/auth/recuperar`);
    await page.getByText("já foi usado ou expirou").waitFor();
    await page.getByRole("link", { name: "Pedir um novo link" }).waitFor();
    ok("link expirado mostra aviso e opção de pedir outro");
    await page.close();
  }
  // 5. Sem sessão, a tela de nova senha não abre
  {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${APP}/redefinir-senha`);
    await page.waitForURL(/\/entrar/);
    ok("tela de nova senha exige o link válido");
  }
} catch (e) {
  falhou = true;
  console.error("✗", e.message);
} finally {
  await browser.close();
  fake.server.close();
  process.exit(falhou ? 1 : 0);
}
