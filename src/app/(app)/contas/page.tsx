import type { Metadata } from "next";
import { db } from "@/db/client";
import {
  ACCOUNT_GROUP_LABEL,
  ACCOUNT_TYPES,
  accountGroup,
  type AccountGroup,
} from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import {
  currentBalance,
  getBalanceSummary,
  listAccounts,
} from "@/server/accounts";
import { listInstitutions } from "@/server/institutions";
import { arquivarConta } from "./actions";
import { AccountForm, InstitutionForm } from "./AccountForm";
import { EditAccountForm } from "./EditAccountForm";

export const metadata: Metadata = { title: "Contas" };

const ORDEM: AccountGroup[] = ["livre", "credito", "beneficio", "investimento", "terceiros"];

export default async function ContasPage() {
  const user = await requireUser();
  const [contas, instituicoes, resumo] = await Promise.all([
    listAccounts(db, user.id, { includeArchived: true }),
    listInstitutions(db, user.id),
    getBalanceSummary(db, user.id),
  ]);
  const hoje = todayISO();
  const beneficios = Object.values(resumo.beneficiosCents).reduce(
    (s, v) => s + (v ?? 0),
    0,
  );
  const SUB: Record<AccountGroup, string> = {
    livre: "Entra no dinheiro livre do Início",
    credito: "Compras entram na data da compra; pagar a fatura é transferência",
    beneficio: "Separados do dinheiro livre",
    investimento: "Fora do dinheiro livre",
    terceiros: "O saldo não é seu. Seus gastos nela aparecem separados e não entram nas despesas nem no orçamento",
  };
  const ativas = contas.filter((c) => !c.archived);
  const arquivadas = contas.filter((c) => c.archived);

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">
        Contas
      </h1>

      {ativas.length > 0 && (
        <section
          aria-label="Totais"
          className="card grid grid-cols-1 divide-y divide-line rounded-2xl sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          <div className="flex flex-col px-5 py-3">
            <span className="hint">Dinheiro livre</span>
            <span className="text-xl font-extrabold">
              {formatBRL(resumo.livreCents)}
            </span>
          </div>
          <div className="flex flex-col px-5 py-3">
            <span className="hint">Benefícios</span>
            <span className="text-xl font-extrabold">
              {formatBRL(beneficios)}
            </span>
          </div>
          <div className="flex flex-col px-5 py-3">
            <span className="hint">Cartões (a pagar)</span>
            <span
              className={`text-xl font-extrabold ${resumo.cartaoDevedorCents > 0 ? "text-warn-text" : ""}`}
            >
              {formatBRL(resumo.cartaoDevedorCents)}
            </span>
          </div>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-4">
          {ativas.length === 0 && (
            <div className="card border-dashed p-5 text-sm">
              <span className="block font-bold">Nenhuma conta ainda</span>
              <span className="text-muted">
                Comece pela conta onde cai o salário. Depois cartão, VR e VT.
              </span>
            </div>
          )}
          {ORDEM.map((g) => {
            const lista = ativas.filter((c) => accountGroup(c.type) === g);
            if (lista.length === 0) return null;
            const total = lista.reduce((s, c) => s + currentBalance(c), 0);
            return (
              <section
                key={g}
                aria-label={ACCOUNT_GROUP_LABEL[g]}
                className="card overflow-hidden"
              >
                <div className="flex items-end justify-between gap-3 px-4 pb-2 pt-4">
                  <div>
                    <h2 className="font-extrabold">{ACCOUNT_GROUP_LABEL[g]}</h2>
                    <span className="hint">{SUB[g]}</span>
                  </div>
                  <strong className="whitespace-nowrap">
                    {formatBRL(total)}
                  </strong>
                </div>
                <ul>
                  {lista.map((c) => {
                    const saldo = currentBalance(c);
                    return (
                      <li key={c.id} className="border-t border-line">
                        <details className="group">
                          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
                            <div className="flex min-w-0 grow flex-col">
                              <span className="truncate text-[15px] font-bold">
                                {c.name}
                              </span>
                              <span className="text-xs text-muted">
                                {c.institutionName} —{" "}
                                {ACCOUNT_TYPES[c.type].label}
                                {c.type === "cartao_credito" &&
                                  c.closingDay &&
                                  `, fecha dia ${c.closingDay} e vence dia ${c.dueDay}`}
                              </span>
                            </div>
                            <span
                              className={`whitespace-nowrap text-[15px] font-extrabold ${saldo < 0 ? "text-warn-text" : ""}`}
                            >
                              {formatBRL(saldo)}
                            </span>
                            <span className="btn btn-ghost min-h-9 px-3 text-accent group-open:hidden">
                              Editar
                            </span>
                            <span className="btn btn-ghost hidden min-h-9 px-3 group-open:inline-flex">
                              Fechar
                            </span>
                          </summary>
                          <EditAccountForm
                            hoje={hoje}
                            conta={{
                              id: c.id,
                              name: c.name,
                              type: c.type,
                              balance: formatBRL(c.type === "cartao_credito" ? -saldo : saldo)
                                .replace("R$", "")
                                .trim(),
                              creditLimit: c.creditLimitCents
                                ? formatBRL(c.creditLimitCents)
                                    .replace("R$", "")
                                    .trim()
                                : "",
                              closingDay: c.closingDay,
                              dueDay: c.dueDay,
                            }}
                          />
                          <form
                            action={arquivarConta}
                            className="flex justify-end bg-ground/50 px-4 pb-4"
                          >
                            <input type="hidden" name="id" value={c.id} />
                            <input type="hidden" name="archived" value="true" />
                            <button className="btn btn-ghost min-h-9 text-sm">
                              Arquivar conta
                            </button>
                          </form>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}

          <details className="card p-4">
            <summary className="cursor-pointer font-bold">
              Instituições ({instituicoes.length})
            </summary>
            <ul className="mb-3 mt-3 flex flex-wrap gap-2">
              {instituicoes.map((i) => (
                <li
                  key={i.id}
                  className="rounded-full bg-surface-2 px-3 py-1 text-sm font-semibold"
                >
                  {i.name}
                </li>
              ))}
            </ul>
            <InstitutionForm />
          </details>

          {arquivadas.length > 0 && (
            <details className="card p-4">
              <summary className="cursor-pointer font-bold">
                Arquivadas ({arquivadas.length})
              </summary>
              <ul className="mt-2">
                {arquivadas.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between py-2 text-sm"
                  >
                    <span className="text-muted">{c.name}</span>
                    <form action={arquivarConta}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="archived" value="false" />
                      <button className="btn btn-ghost text-accent">
                        Reativar
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <section
          aria-label="Nova conta"
          className="card flex flex-col gap-4 p-5 lg:sticky lg:top-8"
        >
          <h2 className="text-[17px] font-extrabold">Nova conta</h2>
          <AccountForm
            institutions={instituicoes.map((i) => ({ id: i.id, name: i.name }))}
            hoje={hoje}
          />
        </section>
      </div>
    </>
  );
}
