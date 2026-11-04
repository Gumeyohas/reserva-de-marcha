import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/db/seed-data";
import { seedUser } from "@/db/seed";
import { categoryInput } from "@/lib/validation";
import {
  createCategory,
  listCategoryTree,
  renameCategory,
  setCategoryArchived,
} from "@/server/categories";
import { DomainError } from "@/server/errors";
import { createTestDb, USER_A, USER_B } from "./helpers/db";

describe("categorias", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    ctx = await createTestDb();
  });
  afterAll(() => ctx.close());

  it("seed cria todas as categorias e é idempotente", async () => {
    expect((await seedUser(ctx.db, USER_A)).created).toBe(true);
    expect((await seedUser(ctx.db, USER_A)).created).toBe(false);
    const tree = await listCategoryTree(ctx.db, USER_A);
    expect(tree).toHaveLength(DEFAULT_CATEGORIES.length);
    const saude = tree.find((c) => c.name === "Saúde")!;
    expect(saude.essential).toBe(true);
    expect(saude.children.map((c) => c.name)).toEqual(["Consultas", "Farmácia", "Exames"]);
  });

  it("subcategoria herda tipo e essencialidade da mãe", async () => {
    const moradia = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Moradia")!;
    const sub = await createCategory(ctx.db, USER_A, categoryInput.parse({ name: "Condomínio", parentId: moradia.id, kind: "receita" }));
    expect(sub.kind).toBe("despesa");
    expect(sub.essential).toBe(true);
  });

  it("não permite terceiro nível", async () => {
    const moradia = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Moradia")!;
    const aluguel = moradia.children.find((c) => c.name === "Aluguel")!;
    await expect(
      createCategory(ctx.db, USER_A, categoryInput.parse({ name: "Reajuste", parentId: aluguel.id })),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("nome duplicado no mesmo nível é bloqueado, em níveis diferentes é permitido", async () => {
    await expect(createCategory(ctx.db, USER_A, categoryInput.parse({ name: "Restaurantes" }))).rejects.toBeInstanceOf(DomainError);
    const bares = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Bares e lazer")!;
    await expect(createCategory(ctx.db, USER_A, categoryInput.parse({ name: "Restaurantes", parentId: bares.id }))).resolves.toBeTruthy();
  });

  it("renomear respeita unicidade", async () => {
    const tree = await listCategoryTree(ctx.db, USER_A);
    const outros = tree.find((c) => c.name === "Outros")!;
    await expect(renameCategory(ctx.db, USER_A, outros.id, "Viagens")).rejects.toBeInstanceOf(DomainError);
    await renameCategory(ctx.db, USER_A, outros.id, "Diversos");
    expect((await listCategoryTree(ctx.db, USER_A)).some((c) => c.name === "Diversos")).toBe(true);
  });

  it("arquivar a mãe arquiva as filhas; filha não volta antes da mãe", async () => {
    const transporte = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Transporte")!;
    const onibus = transporte.children.find((c) => c.name === "Ônibus")!;
    await setCategoryArchived(ctx.db, USER_A, transporte.id, true);
    expect((await listCategoryTree(ctx.db, USER_A)).some((c) => c.name === "Transporte")).toBe(false);
    await expect(setCategoryArchived(ctx.db, USER_A, onibus.id, false)).rejects.toThrow("categoria-mãe");
    await setCategoryArchived(ctx.db, USER_A, transporte.id, false);
    await setCategoryArchived(ctx.db, USER_A, onibus.id, false);
    const back = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Transporte")!;
    expect(back.children.some((c) => c.name === "Ônibus")).toBe(true);
  });

  it("outro usuário não enxerga nem altera", async () => {
    await seedUser(ctx.db, USER_B);
    const a = (await listCategoryTree(ctx.db, USER_A)).find((c) => c.name === "Saúde")!;
    await expect(renameCategory(ctx.db, USER_B, a.id, "Hack")).rejects.toBeInstanceOf(DomainError);
    expect((await listCategoryTree(ctx.db, USER_B)).some((c) => c.name === "Diversos")).toBe(false);
  });
});
