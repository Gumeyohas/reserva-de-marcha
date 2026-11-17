import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { listBatches } from "@/server/imports";
import { carregarOpcoes } from "../movimentacoes/opcoes";
import { desfazer } from "./actions";
import { ImportFlow } from "./ImportFlow";

export const metadata: Metadata = { title: "Importar" };

export default async function ImportarPage() {
  const user = await requireUser();
  const [{ contas, categorias }, lotes] = await Promise.all([carregarOpcoes(user.id), listBatches(db, user.id)]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link href="/movimentacoes" aria-label="Voltar" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Importar</h1>
          <p className="text-sm text-muted">Fatura ou extrato → conferência → lançamentos</p>
        </div>
      </header>

      {contas.length === 0 ? (
        <Link href="/contas" className="rounded-2xl border border-dashed border-line bg-surface p-4 text-sm">
          <span className="block font-bold">Cadastre suas contas primeiro</span>
          <span className="text-muted">Cartão Nubank (com fechamento e vencimento), conta do VR (Pluxee) e conta Bradesco.</span>
        </Link>
      ) : (
        <ImportFlow contas={contas} categorias={categorias} />
      )}

      {lotes.length > 0 && (
        <section aria-label="Importações anteriores" className="overflow-hidden rounded-2xl border border-line bg-surface">
          <h2 className="px-4 pb-1 pt-3 text-[15px] font-bold">Importações anteriores</h2>
          <ul className="divide-y divide-line">
            {lotes.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex min-w-0 grow flex-col">
                  <span className="truncate text-sm font-bold">{b.fileName}</span>
                  <span className="text-xs text-muted">
                    {b.accountName} · {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(b.createdAt)} · {b.ativos} ativo(s)
                  </span>
                </span>
                {b.ativos > 0 && (
                  <details className="shrink-0">
                    <summary className="cursor-pointer text-sm font-bold text-warn-text">Desfazer</summary>
                    <form action={desfazer} className="mt-2">
                      <input type="hidden" name="id" value={b.id} />
                      <button className="h-10 rounded-lg bg-warn-soft px-3 text-xs font-bold text-warn-text">Confirmar</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
