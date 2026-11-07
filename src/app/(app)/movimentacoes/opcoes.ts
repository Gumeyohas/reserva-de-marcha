import "server-only";
import { db } from "@/db/client";
import { listAccounts } from "@/server/accounts";
import { listCategoryTree } from "@/server/categories";
import type { CategoriaOpcao, ContaOpcao } from "./TransactionForm";

/** Contas e categorias ativas para os seletores do formulário. */
export async function carregarOpcoes(userId: string): Promise<{ contas: ContaOpcao[]; categorias: CategoriaOpcao[] }> {
  const [contas, tree] = await Promise.all([listAccounts(db, userId), listCategoryTree(db, userId)]);
  return {
    contas: contas.map((c) => ({ id: c.id, name: c.name, type: c.type, institutionName: c.institutionName })),
    categorias: tree.map((c) => ({ id: c.id, name: c.name, kind: c.kind, children: c.children.map((f) => ({ id: f.id, name: f.name })) })),
  };
}
