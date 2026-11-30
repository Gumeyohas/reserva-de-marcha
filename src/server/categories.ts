import { cache } from "react";
import { and, asc, eq } from "drizzle-orm";
import { categories, type Category, type ExpenseClass } from "@/db/schema";
import type { DB } from "@/db/types";
import type { CategoryInput } from "@/lib/validation";
import { audit } from "./audit";
import { DomainError, isUniqueViolation } from "./errors";

export interface CategoryNode extends Category {
  children: Category[];
}

export const listCategoryTree = cache(async function listCategoryTree(db: DB, userId: string, opts: { includeArchived?: boolean } = {}) {
  const rows = await db
    .select()
    .from(categories)
    .where(
      opts.includeArchived
        ? eq(categories.userId, userId)
        : and(eq(categories.userId, userId), eq(categories.archived, false)),
    )
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  const roots: CategoryNode[] = rows.filter((r) => r.parentId === null).map((r) => ({ ...r, children: [] }));
  const byId = new Map(roots.map((r) => [r.id, r]));
  for (const r of rows) if (r.parentId) byId.get(r.parentId)?.children.push(r);
  return roots;
});

async function getOwned(db: DB, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)));
  if (!row) throw new DomainError("Categoria não encontrada");
  return row;
}

export async function createCategory(db: DB, userId: string, input: CategoryInput) {
  let kind = input.kind;
  let essential = input.essential;
  if (input.parentId) {
    const parent = await getOwned(db, userId, input.parentId);
    if (parent.parentId) throw new DomainError("Subcategoria não pode ter outra subcategoria");
    // Subcategoria herda o tipo da categoria-mãe
    kind = parent.kind;
    essential = essential || parent.essential;
  }
  try {
    const [row] = await db
      .insert(categories)
      .values({ userId, name: input.name, kind, essential, color: input.color, parentId: input.parentId, sortOrder: 999 })
      .returning();
    await audit(db, userId, "create", "category", row!.id, { name: input.name });
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("Já existe uma categoria com esse nome aqui");
    throw err;
  }
}

export async function renameCategory(db: DB, userId: string, id: string, name: string) {
  await getOwned(db, userId, id);
  try {
    await db
      .update(categories)
      .set({ name, updatedAt: new Date() })
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
    await audit(db, userId, "update", "category", id, { name });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("Já existe uma categoria com esse nome aqui");
    throw err;
  }
}

/**
 * Categorias não são apagadas, só arquivadas: o histórico de lançamentos continua íntegro.
 * Arquivar uma categoria-mãe arquiva as subcategorias junto.
 */
export async function setCategoryArchived(db: DB, userId: string, id: string, archived: boolean) {
  const cat = await getOwned(db, userId, id);
  if (!archived && cat.parentId) {
    const parent = await getOwned(db, userId, cat.parentId);
    if (parent.archived) throw new DomainError("Reative a categoria-mãe primeiro");
  }
  await db.transaction(async (tx) => {
    await tx
      .update(categories)
      .set({ archived, updatedAt: new Date() })
      .where(and(eq(categories.id, id), eq(categories.userId, userId)));
    if (archived && !cat.parentId) {
      await tx
        .update(categories)
        .set({ archived: true, updatedAt: new Date() })
        .where(and(eq(categories.parentId, id), eq(categories.userId, userId)));
    }
  });
  await audit(db, userId, archived ? "archive" : "restore", "category", id);
}

export async function setCategoryEssential(db: DB, userId: string, id: string, essential: boolean) {
  await getOwned(db, userId, id);
  await db
    .update(categories)
    .set({ essential, updatedAt: new Date() })
    .where(and(eq(categories.id, id), eq(categories.userId, userId)));
  await audit(db, userId, "update", "category", id, { essential });
}

/** Classe da despesa: obrigatório, essencial, discricionário ou assinatura (vazio herda da categoria mãe). */
export async function setCategoryClass(db: DB, userId: string, id: string, expenseClass: ExpenseClass | null) {
  await getOwned(db, userId, id);
  await db
    .update(categories)
    .set({ expenseClass, updatedAt: new Date() })
    .where(and(eq(categories.id, id), eq(categories.userId, userId)));
  await audit(db, userId, "update", "category", id, { expenseClass });
}
