import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { startFake } from "./fake-gotrue.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const pg = new PGlite();
await migrate(drizzle(pg), { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname });
const srv = new PGLiteSocketServer({ db: pg, port: 5434, maxConnections: 1 }); await srv.start();
const fake = startFake(54329, "teste@exemplo.com");
const b = await chromium.launch(); const p = await b.newPage();
p.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 200)));
try {
  await p.goto("http://localhost:3460/entrar");
  await p.fill("input[name=email]", "teste@exemplo.com"); await p.fill("input[name=senha]", "senha-de-teste-123");
  await p.click("button:has-text('Entrar')");
  await p.waitForURL(/\/inicio/);
  const t = Date.now();
  await p.getByRole("heading", { name: "Este mês" }).waitFor({ timeout: 20000 });
  console.log("inicio vazio ok em", Date.now() - t, "ms");
  await p.goto("http://localhost:3460/inicio?senha=ok");
  await p.getByText("Senha alterada").waitFor({ timeout: 20000 });
  console.log("inicio?senha=ok ok");
} catch (e) { console.log("FALHA:", e.message.split("\n")[0]); await p.screenshot({ path: "/tmp/inicio.png" }); process.exitCode = 1; }
await b.close(); fake.server.close(); await srv.stop(); process.exit(process.exitCode ?? 0);
