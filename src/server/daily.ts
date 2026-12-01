import { eq } from "drizzle-orm";
import type { DB } from "@/db/types";
import { dailyBriefs } from "@/db/schema";
import { gerarResumo, salvarResumo, usuariosComResumo } from "./brief";
import { enviadorPadrao, enviarAviso, type Enviador } from "./push";

/** Gera, grava e envia o resumo do dia de um usuário. Devolve quantos aparelhos receberam. */
export async function enviarResumoDe(db: DB, userId: string, hoje: string, enviar: Enviador | null = enviadorPadrao) {
  const r = await gerarResumo(db, userId, hoje);
  const row = await salvarResumo(db, userId, r);
  const corpo = r.itens
    .slice(1, 4)
    .map((i) => i.texto)
    .join("\n");
  const n = await enviarAviso(db, userId, { title: r.titulo, body: corpo || "Abra para ver o resumo do dia.", url: "/inicio", tag: `resumo-${hoje}` }, enviar);
  await db.update(dailyBriefs).set({ sentCount: row.sentCount + n }).where(eq(dailyBriefs.id, row.id));
  return n;
}

/** Roda para todos os usuários com o resumo ligado. Um erro num usuário não para os outros. */
export async function enviarResumos(db: DB, hoje: string, enviar: Enviador | null = enviadorPadrao) {
  const usuarios = await usuariosComResumo(db);
  let enviados = 0;
  let falhas = 0;
  for (const u of usuarios) {
    try {
      enviados += await enviarResumoDe(db, u, hoje, enviar);
    } catch (err) {
      falhas++;
      console.error("resumo", u, err);
    }
  }
  return { usuarios: usuarios.length, enviados, falhas };
}
