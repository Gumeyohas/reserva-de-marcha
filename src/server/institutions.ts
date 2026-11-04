import { and, asc, eq } from "drizzle-orm";
import { institutions } from "@/db/schema";
import type { DB } from "@/db/types";
import type { InstitutionInput } from "@/lib/validation";
import { audit } from "./audit";
import { DomainError, isUniqueViolation } from "./errors";

export function listInstitutions(db: DB, userId: string) {
  return db
    .select()
    .from(institutions)
    .where(and(eq(institutions.userId, userId), eq(institutions.archived, false)))
    .orderBy(asc(institutions.name));
}

export async function createInstitution(db: DB, userId: string, input: InstitutionInput) {
  try {
    const [row] = await db.insert(institutions).values({ ...input, userId }).returning();
    await audit(db, userId, "create", "institution", row!.id, { name: input.name });
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("Já existe uma instituição com esse nome");
    throw err;
  }
}
