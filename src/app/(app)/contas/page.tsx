import type { Metadata } from "next";
import { db } from "@/db/client";
import { ACCOUNT_GROUP_LABEL, ACCOUNT_TYPES, accountGroup, type AccountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { currentBalance, listAccounts } from "@/server/accounts";
import { listInstitutions } from "@/server/institutions";
import { arquivarConta } from "./actions";
import { AccountForm, InstitutionForm } from "./AccountForm";

export const metadata: Metadata = { title: "Contas" };

const ORDEM: AccountGroup[] = ["livre", "credito", "beneficio", "investimento"];

export default async function ContasPage() {
  const user = await requireUser();
  const [contas, instituicoes] = await Promise.all([
    listAccounts(db, user.id, { includeArchived: true }),
    listInstitutions(db, user.id),
  ]);
  const ativas = contas.filter((c) => !c.archived);
  const arquivadas = contas.filter((c) => c.archived);

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight">Contas</h1>

      {ORDEM.map((g) => {
        const lista = ativas.filter((c) => accountGroup(c.type) === g);
        if (lista.length === 0) return null;
        return (
          <section key={g} aria-label={ACCOUNT_GROUP_LABEL[g]} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <h2 className="px-4 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted">{ACCOUNT_GROUP_LABEL[g]}</h2>
            <ul>
              {lista.map((c) => (
                <li key={c.id} className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0">
                  <div className="flex min-w-0 grow flex-col">
                    <span className="truncate text-[15px] font-bold">{c.name}</span>
                    <span className="text-xs text-muted">
                      {c.institutionName} · {ACCOUNT_TYPES[c.type].short}
                      {c.type === "cartao_credito" && c.closingDay && ` · fecha ${c.closingDay}, vence ${c.dueDay}`}
                    </span>
                  </div>
                  <span className="text-[15px] font-bold">{formatBRL(currentBalance(c))}</span>
                  <form action={arquivarConta}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="archived" value="true" />
                    <button aria-label={`Arquivar ${c.name}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-2">
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" /></svg>
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section aria-label="Nova conta" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-base font-bold">Nova conta</h2>
        <AccountForm institutions={instituicoes.map((i) => ({ id: i.id, name: i.name }))} />
      </section>

      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="cursor-pointer text-base font-bold">Instituições ({instituicoes.length})</summary>
        <ul className="mb-3 mt-2 flex flex-wrap gap-2">
          {instituicoes.map((i) => (
            <li key={i.id} className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold">
              {i.name}
            </li>
          ))}
        </ul>
        <InstitutionForm />
      </details>

      {arquivadas.length > 0 && (
        <details className="rounded-2xl border border-line bg-surface p-4">
          <summary className="cursor-pointer text-base font-bold">Arquivadas ({arquivadas.length})</summary>
          <ul className="mt-2">
            {arquivadas.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-muted">{c.name}</span>
                <form action={arquivarConta}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="archived" value="false" />
                  <button className="min-h-11 px-2 font-bold text-accent">Reativar</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
