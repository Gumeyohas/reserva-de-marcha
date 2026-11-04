import { auditLog } from "@/db/schema";
import type { DB } from "@/db/types";

export async function audit(
  db: DB,
  userId: string,
  action: "create" | "update" | "archive" | "restore",
  entity: string,
  entityId: string | null,
  details?: Record<string, unknown>,
) {
  await db.insert(auditLog).values({ userId, action, entity, entityId, details: details ?? null });
}
