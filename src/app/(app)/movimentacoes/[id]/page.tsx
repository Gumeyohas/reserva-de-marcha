import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { listAttachments } from "@/server/attachments";
import { DomainError } from "@/server/errors";
import { planOfTransaction } from "@/server/cards";
import { getTransaction } from "@/server/transactions";
import { abrirAnexo, excluirAnexo, excluirLancamento } from "../actions";
import { carregarOpcoes } from "../opcoes";
import { TransactionForm } from "../TransactionForm";
import { AttachmentForm } from "./AttachmentForm";

export const metadata: Metadata = { title: "Lançamento" };

function kb(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export default async function LancamentoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ novo?: string }> }) {
  const user = await requireUser();
  const [{ id }, { novo }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();

  let t;
  try {
    t = await getTransaction(db, user.id, id);
  } catch (err) {
    if (err instanceof DomainError) notFound();
    throw err;
  }
  const [{ contas, categorias }, anexos, plano] = await Promise.all([carregarOpcoes(user.id), listAttachments(db, user.id, id), planOfTransaction(db, user.id, id)]);
  const voltar = `/movimentacoes?mes=${t.date ? t.date.slice(0, 7) : "sem-data"}`;

  return (
    <>
      <header className="flex items-center gap-2">
        <Link href={voltar} aria-label="Voltar" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight">{novo ? "Lançamento salvo" : "Editar lançamento"}</h1>
      </header>

      {plano && (
        <Link href={`/cartoes/${t.accountId}`} className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-accent-strong">
          <strong className="block">Compra parcelada em {plano.installments}x</strong>
          Valor, data e cartão vêm do parcelamento. Você pode mudar descrição, categoria e observações aqui. Para mudar o resto, exclua e registre de novo. <span className="font-bold underline">Ver faturas</span>
        </Link>
      )}

      <section aria-label="Comprovantes" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-base font-bold">Comprovantes ({anexos.length})</h2>
        {anexos.length > 0 && (
          <ul className="flex flex-col divide-y divide-line">
            {anexos.map((a) => (
              <li key={a.id} className="flex items-center gap-2 py-2">
                <form action={abrirAnexo} className="min-w-0 grow">
                  <input type="hidden" name="id" value={a.id} />
                  <button className="flex min-h-11 w-full flex-col items-start text-left">
                    <span className="truncate text-sm font-bold text-accent">{a.fileName}</span>
                    <span className="text-xs text-muted">
                      {a.mimeType === "application/pdf" ? "PDF" : "Imagem"} · {kb(a.sizeBytes)}
                    </span>
                  </button>
                </form>
                <form action={excluirAnexo}>
                  <input type="hidden" name="id" value={a.id} />
                  <button aria-label={`Remover ${a.fileName}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-2">
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </svg>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <AttachmentForm transactionId={id} />
      </section>

      <TransactionForm
        contas={contas}
        categorias={categorias}
        inicial={{
          id: t.id,
          kind: t.kind,
          accountId: t.accountId,
          toAccountId: t.toAccountId,
          amount: formatBRL(t.amountCents).replace("R$ ", ""),
          date: t.date ?? "",
          description: t.description,
          categoryId: t.categoryId,
          paymentMethod: t.paymentMethod,
          status: t.status,
          aConfirmar: t.confirmation === "a_confirmar",
          recurring: t.recurring,
          notes: t.notes ?? "",
        }}
      />

      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm font-bold text-warn-text">Excluir lançamento</summary>
        <form action={excluirLancamento} className="mt-3 flex flex-col gap-2">
          <input type="hidden" name="id" value={t.id} />
          <p className="text-sm text-muted">Ele sai das telas e do saldo. Fica registrado no histórico de auditoria.</p>
          <button className="h-11 rounded-xl bg-warn-soft font-bold text-warn-text">Confirmar exclusão</button>
        </form>
      </details>
    </>
  );
}
