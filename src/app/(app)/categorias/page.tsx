import type { Metadata } from "next";
import { db } from "@/db/client";
import type { Category } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { listCategoryTree } from "@/server/categories";
import { alternarArquivada, alternarEssencial, definirClasse } from "./actions";
import { NewCategoryForm, RenameForm } from "./CategoryForms";

export const metadata: Metadata = { title: "Categorias" };

const KIND_LABEL = {
  despesa: "Despesas",
  receita: "Receitas",
  investimento: "Investimentos",
} as const;

const CLASSES = [
  ["", "Herdar da categoria mãe"],
  ["obrigatorio", "Obrigatório (aluguel, contas)"],
  ["essencial", "Essencial (mercado, saúde)"],
  ["discricionario", "Livre (lazer, compras)"],
  ["assinatura", "Assinatura"],
] as const;

function Acoes({ c }: { c: Category }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {c.kind === "despesa" && (
        <form action={definirClasse} className="flex items-end gap-2">
          <input type="hidden" name="id" value={c.id} />
          <label className="field">
            Classe da despesa
            <select name="classe" defaultValue={c.expenseClass ?? ""} className="input">
              {CLASSES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <button className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">Salvar classe</button>
        </form>
      )}
      <form action={alternarEssencial}>
        <input type="hidden" name="id" value={c.id} />
        <input type="hidden" name="essential" value={String(!c.essential)} />
        <button className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">
          {c.essential ? "Deixar de ser essencial" : "Marcar como essencial"}
        </button>
      </form>
      <form action={alternarArquivada}>
        <input type="hidden" name="id" value={c.id} />
        <input type="hidden" name="archived" value={String(!c.archived)} />
        <button className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">
          {c.archived ? "Reativar" : "Arquivar"}
        </button>
      </form>
    </div>
  );
}

export default async function CategoriasPage() {
  const user = await requireUser();
  const tree = await listCategoryTree(db, user.id, { includeArchived: true });
  const ativas = tree.filter((c) => !c.archived);
  const arquivadas = tree
    .flatMap((c) => [c, ...c.children])
    .filter((c) => c.archived);

  return (
    <>
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">
          Categorias
        </h1>
        <p className="text-sm text-muted">
          Toque para renomear, criar subcategorias, marcar o que é essencial e definir a classe. Obrigatórios e assinaturas não gastam a verba de gastos livres.
        </p>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          {(["despesa", "receita", "investimento"] as const).map((kind) => {
            const lista = ativas.filter((c) => c.kind === kind);
            if (lista.length === 0) return null;
            return (
              <section
                key={kind}
                aria-label={KIND_LABEL[kind]}
                className="overflow-hidden rounded-2xl border border-line bg-surface"
              >
                <h2 className="px-4 pb-1 pt-3 text-sm font-extrabold text-muted">
                  {KIND_LABEL[kind]}
                </h2>
                <ul>
                  {lista.map((c) => {
                    const filhas = c.children.filter((f) => !f.archived);
                    return (
                      <li
                        key={c.id}
                        className="border-t border-line first:border-t-0"
                      >
                        <details className="group">
                          <summary className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2">
                            <span
                              aria-hidden="true"
                              className="h-3 w-3 shrink-0 rounded-[3px]"
                              style={{ background: c.color }}
                            />
                            <span className="grow text-[15px] font-bold">
                              {c.name}
                            </span>
                            {c.essential && (
                              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent-strong">
                                Essencial
                              </span>
                            )}
                            {filhas.length > 0 && (
                              <span className="text-xs text-muted">
                                {filhas.length}
                              </span>
                            )}
                          </summary>
                          <div className="flex flex-col gap-3 bg-surface-2/50 px-4 pb-4 pt-1">
                            <RenameForm id={c.id} name={c.name} />
                            <Acoes c={c} />
                            {filhas.length > 0 && (
                              <ul className="flex flex-col gap-2">
                                {filhas.map((f) => (
                                  <li
                                    key={f.id}
                                    className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3"
                                  >
                                    <RenameForm id={f.id} name={f.name} />
                                    <Acoes c={f} />
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="flex flex-col gap-4 lg:sticky lg:top-8">
          <section
            aria-label="Nova categoria"
            className="card flex flex-col gap-3 p-4"
          >
            <h2 className="text-base font-bold">Nova categoria</h2>
            <NewCategoryForm
              parents={ativas.map((c) => ({ id: c.id, name: c.name }))}
            />
          </section>

          {arquivadas.length > 0 && (
            <details className="rounded-2xl border border-line bg-surface p-4">
              <summary className="cursor-pointer text-base font-bold">
                Arquivadas ({arquivadas.length})
              </summary>
              <ul className="mt-2 flex flex-col gap-2">
                {arquivadas.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-muted">{c.name}</span>
                    <form action={alternarArquivada}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="archived" value="false" />
                      <button className="min-h-11 px-2 font-bold text-accent">
                        Reativar
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
