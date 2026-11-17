import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { carregarOpcoes } from "../opcoes";
import { TransactionForm } from "../TransactionForm";

export const metadata: Metadata = { title: "Novo lançamento" };

export default async function NovaPage({ searchParams }: { searchParams: Promise<{ tipo?: string; conta?: string; para?: string; valor?: string; desc?: string }> }) {
  const user = await requireUser();
  const [{ contas, categorias }, sp] = await Promise.all([carregarOpcoes(user.id), searchParams]);

  if (contas.length === 0) {
    return (
      <>
        <h1 className="text-2xl font-extrabold tracking-tight">Novo lançamento</h1>
        <Link href="/contas" className="rounded-2xl border border-dashed border-line bg-surface p-4 text-sm">
          <span className="block font-bold">Cadastre uma conta primeiro</span>
          <span className="text-muted">Todo lançamento sai de uma conta ou entra nela.</span>
        </Link>
      </>
    );
  }

  const kind = sp.tipo === "receita" || sp.tipo === "transferencia" ? sp.tipo : "despesa";
  const para = contas.find((c) => c.id === sp.para)?.id ?? null;
  // Pagamento de fatura: sai da primeira conta de dinheiro livre, entra no cartão
  const conta =
    contas.find((c) => c.id === sp.conta)?.id ??
    (para ? contas.find((c) => c.id !== para && ["corrente", "salario", "poupanca"].includes(c.type))?.id : undefined) ??
    contas[0]!.id;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link href="/movimentacoes" aria-label="Voltar" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight">Novo lançamento</h1>
      </header>
      <TransactionForm
        contas={contas}
        categorias={categorias}
        inicial={{
          kind,
          accountId: conta,
          toAccountId: kind === "transferencia" ? para : null,
          amount: /^[\d.,]{1,15}$/.test(sp.valor ?? "") ? sp.valor! : "",
          date: todayISO(),
          description: (sp.desc ?? "").slice(0, 120),
          categoryId: null,
          paymentMethod: null,
          status: "pago",
          aConfirmar: false,
          recurring: false,
          notes: "",
        }}
      />
    </div>
  );
}
