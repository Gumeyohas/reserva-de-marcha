"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { campo, executar } from "@/server/acao";
import { definirNomeNaCarteira, gerarChaveCaptura, revogarChaveCaptura } from "@/server/capture";
import { enviarResumoDe } from "@/server/daily";
import { desinscrever, enviarAviso, enviadorPadrao, inscrever } from "@/server/push";
import { setSettings } from "@/server/settings";

const TELA = ["/ajustes/automacao", "/ajustes", "/inicio"];

export type EstadoChave = { ok: boolean; message: string; chave?: string } | null;

/** Cria uma chave nova (a anterior para de funcionar). A chave só aparece nesta resposta. */
export async function novaChave(): Promise<EstadoChave> {
  const user = await requireUser();
  const chave = await gerarChaveCaptura(db, user.id);
  revalidatePath("/ajustes/automacao");
  return { ok: true, message: "Chave criada. Copie agora: ela não aparece de novo.", chave };
}

export async function revogarChave(_p: EstadoForm): Promise<EstadoForm> {
  return executar((u) => revogarChaveCaptura(db, u), "Chave desligada. O Atalho para de registrar.", TELA);
}

export async function nomeNaCarteira(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => definirNomeNaCarteira(db, u, campo.uuid(f, "accountId"), campo.texto(f, "walletName")), "Cartão ligado", TELA);
}

const inscricao = z.object({ endpoint: z.url(), keys: z.object({ p256dh: z.string().min(10), auth: z.string().min(5) }) });

/** Chamado pelo navegador depois de aceitar as notificações. */
export async function salvarInscricao(sub: unknown, device: string): Promise<EstadoForm> {
  const user = await requireUser();
  const s = inscricao.safeParse(sub);
  if (!s.success) return { ok: false, message: "O navegador não mandou uma inscrição válida." };
  await inscrever(db, user.id, s.data, device);
  revalidatePath("/ajustes/automacao");
  return { ok: true, message: "Notificações ligadas neste aparelho" };
}

export async function removerInscricao(endpoint: string): Promise<EstadoForm> {
  const user = await requireUser();
  await desinscrever(db, user.id, endpoint);
  revalidatePath("/ajustes/automacao");
  return { ok: true, message: "Notificações desligadas neste aparelho" };
}

export async function removerAparelho(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => desinscrever(db, u, campo.texto(f, "endpoint")), "Aparelho removido", TELA);
}

export async function testarAviso(): Promise<EstadoForm> {
  const user = await requireUser();
  if (!enviadorPadrao) return { ok: false, message: "Faltam as chaves de notificação na Vercel (VAPID). Veja o README." };
  const n = await enviarAviso(db, user.id, { title: "Reserva de Marcha", body: "Notificação de teste: está funcionando.", url: "/inicio", tag: "teste" });
  return n > 0 ? { ok: true, message: `Enviada para ${n} ${n === 1 ? "aparelho" : "aparelhos"}` } : { ok: false, message: "Nenhum aparelho recebeu. Ligue as notificações neste aparelho primeiro." };
}

export async function alternarResumo(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  const ligar = campo.sim(f, "ligar");
  return executar((u) => setSettings(db, u, { dailyBrief: ligar }), ligar ? "Resumo diário ligado" : "Resumo diário desligado", TELA);
}

/** Gera o resumo de hoje e manda a notificação agora (o automático roda às 7h). */
export async function resumoAgora(_p: EstadoForm): Promise<EstadoForm> {
  const user = await requireUser();
  const n = await enviarResumoDe(db, user.id, todayISO());
  for (const p of TELA) revalidatePath(p);
  return { ok: true, message: n > 0 ? `Resumo gerado e enviado para ${n} ${n === 1 ? "aparelho" : "aparelhos"}` : "Resumo gerado (veja no Início). Nenhum aparelho com notificação ligada." };
}
