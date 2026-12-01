import { and, eq } from "drizzle-orm";
import webpush from "web-push";
import type { DB } from "@/db/types";
import { pushSubscriptions } from "@/db/schema";
import { audit } from "./audit";
import { DomainError } from "./errors";

export interface Aviso {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

/** Quem envia de fato (trocável nos testes). Devolve o status HTTP do serviço de push. */
export type Enviador = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<number>;

let configurado = false;
/** Envio pelo protocolo Web Push com as chaves VAPID das variáveis de ambiente. Sem chaves, não envia. */
export const enviadorPadrao: Enviador | null =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? async (sub, payload) => {
        if (!configurado) {
          webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:avisos@example.com", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
          configurado = true;
        }
        try {
          const r = await webpush.sendNotification(sub, payload, { TTL: 60 * 60 * 12, urgency: "normal" });
          return r.statusCode;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status) return status;
          throw err;
        }
      }
    : null;

export interface Inscricao {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function inscrever(db: DB, userId: string, s: Inscricao, device: string | null) {
  if (!/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw new DomainError("Inscrição inválida");
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, device: device?.slice(0, 120) ?? null })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: s.keys.p256dh, auth: s.keys.auth, device: device?.slice(0, 120) ?? null, updatedAt: new Date() } });
  await audit(db, userId, "create", "push_subscription", userId, { device });
}

export async function desinscrever(db: DB, userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function listarInscricoes(db: DB, userId: string) {
  return db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
}

/** Envia para todos os aparelhos do usuário. Inscrições expiradas (404/410) são apagadas. Devolve quantos receberam. */
export async function enviarAviso(db: DB, userId: string, aviso: Aviso, enviar: Enviador | null = enviadorPadrao): Promise<number> {
  if (!enviar) return 0;
  const subs = await listarInscricoes(db, userId);
  let ok = 0;
  const payload = JSON.stringify(aviso);
  for (const s of subs) {
    try {
      const status = await enviar({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      } else if (status >= 200 && status < 300) {
        ok++;
        await db.update(pushSubscriptions).set({ lastOkAt: new Date() }).where(eq(pushSubscriptions.id, s.id));
      }
    } catch (err) {
      console.error("push", err);
    }
  }
  return ok;
}
