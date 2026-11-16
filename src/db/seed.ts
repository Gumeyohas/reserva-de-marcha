import { and, eq, isNull } from "drizzle-orm";
import { categories, institutions } from "./schema";
import { DEFAULT_CATEGORIES, DEFAULT_INSTITUTIONS } from "./seed-data";
import type { DB } from "./types";

/**
 * Cria a estrutura inicial do usuário. Idempotente: rodar de novo não duplica nada
 * e não recria o que o usuário renomeou ou arquivou.
 */
const jaVerificados = new Set<string>();

export async function seedUser(db: DB, userId: string): Promise<{ created: boolean }> {
  // Depois da primeira verificação, esta instância do servidor não consulta o banco de novo
  if (jaVerificados.has(userId)) return { created: false };
  const r = await seedUserNoCache(db, userId);
  jaVerificados.add(userId);
  return r;
}

async function seedUserNoCache(db: DB, userId: string): Promise<{ created: boolean }> {
  const existing = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.system, true)))
    .limit(1);
  if (existing.length > 0) return { created: false };

  await db.transaction(async (tx) => {
    await tx
      .insert(institutions)
      .values(DEFAULT_INSTITUTIONS.map((i) => ({ ...i, userId })))
      .onConflictDoNothing();

    let order = 0;
    for (const c of DEFAULT_CATEGORIES) {
      const [parent] = await tx
        .insert(categories)
        .values({
          userId,
          name: c.name,
          kind: c.kind ?? "despesa",
          essential: c.essential ?? false,
          color: c.color,
          icon: c.icon,
          sortOrder: order++,
          system: true,
        })
        .onConflictDoNothing()
        .returning({ id: categories.id });
      const parentId =
        parent?.id ??
        (
          await tx
            .select({ id: categories.id })
            .from(categories)
            .where(and(eq(categories.userId, userId), isNull(categories.parentId), eq(categories.name, c.name)))
        )[0]?.id;
      if (!parentId || !c.children) continue;
      await tx
        .insert(categories)
        .values(
          c.children.map((name, i) => ({
            userId,
            parentId,
            name,
            kind: c.kind ?? "despesa",
            essential: c.essential ?? false,
            color: c.color,
            icon: c.icon,
            sortOrder: i,
            system: true,
          })),
        )
        .onConflictDoNothing();
    }
  });
  return { created: true };
}
