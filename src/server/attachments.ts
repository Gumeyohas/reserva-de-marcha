import { and, asc, eq } from "drizzle-orm";
import { attachments } from "@/db/schema";
import type { DB } from "@/db/types";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { getTransaction } from "./transactions";

export const BUCKET = "comprovantes";

export function listAttachments(db: DB, userId: string, transactionId: string) {
  return db
    .select()
    .from(attachments)
    .where(and(eq(attachments.userId, userId), eq(attachments.transactionId, transactionId)))
    .orderBy(asc(attachments.createdAt));
}

/** Caminho no bucket: a primeira pasta é sempre o id do usuário (exigido pela política de acesso). */
export function caminhoAnexo(userId: string, transactionId: string, nome: string): string {
  return `${userId}/${transactionId}/${crypto.randomUUID()}-${nome}`;
}

export async function registerAttachment(
  db: DB,
  userId: string,
  transactionId: string,
  a: { storagePath: string; fileName: string; mimeType: string; sizeBytes: number },
) {
  await getTransaction(db, userId, transactionId);
  if (!a.storagePath.startsWith(`${userId}/${transactionId}/`)) throw new DomainError("Caminho inválido");
  const [row] = await db.insert(attachments).values({ userId, transactionId, ...a }).returning();
  await audit(db, userId, "create", "attachment", row!.id, { transactionId, fileName: a.fileName });
  return row!;
}

export async function getAttachment(db: DB, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, id), eq(attachments.userId, userId)));
  if (!row) throw new DomainError("Anexo não encontrado");
  return row;
}

export async function removeAttachment(db: DB, userId: string, id: string) {
  const row = await getAttachment(db, userId, id);
  await db.delete(attachments).where(and(eq(attachments.id, id), eq(attachments.userId, userId)));
  await audit(db, userId, "archive", "attachment", id, { fileName: row.fileName });
  return row;
}
