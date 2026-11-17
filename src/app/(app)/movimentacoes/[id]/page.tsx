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
import { getReimbursementOfExpense } from "@/server/benefits";
import { STATUS_REEMBOLSO } from "@/lib/benefits";
import { formatShortDate } from "@/lib/dates";
import { FormAcao } from "@/components/FormAcao";
import { pedirReembolso } from "../../beneficios/actions";
import { abrirAnexo, excluirAnexo, excluirLancamento } from "../actions";
import { carregarOpcoes } from "../opcoes";
import { TransactionForm } from "../TransactionForm";
import { AttachmentForm } from "./AttachmentForm";

export const metadata: Metadata = { title: "Lançamento" };

function kb(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export default async function LancamentoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ novo?: string }>;
}) {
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
  const [{ contas, categorias }, anexos, plano, reembolso] = await Promise.all([
    carregarOpcoes(user.id),
    listAttachments(db, user.id, id),
    planOfTransaction(db, user.id, id),
    t.kind === "despesa"
      ? getReimbursementOfExpense(db, user.id, id)
      : Promise.resolve(null),
  ]);
  const voltar = `/movimentacoes?mes=${t.date ? t.date.slice(0, 7) : "sem-data"}`;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link
          href={voltar}
          aria-label="Voltar"
          className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl"
        >
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {novo ? "Lançamento salvo" : "Editar lançamento"}
        </h1>
      </header>

      {plano && (
        <Link
          href={`/cartoes/${t.accountId}`}
          className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-accent-strong"
        >
          <strong className="block">
            Compra parcelada em {plano.installments}x
          </strong>
          Valor, data e cartão vêm do parcelamento. Você pode mudar descrição,
          categoria e observações aqui. Para mudar o resto, exclua e registre de
          novo. <span className="font-bold underline">Ver faturas</span>
        </Link>
      )}

      {t.reimbursesId && (
        <Link
          href={`/movimentacoes/${t.reimbursesId}`}
          className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-accent-strong"
        >
          <strong className="block">Crédito de reembolso</strong>
          Este valor compensa uma despesa médica: entra no saldo, mas não conta
          como receita.{" "}
          <span className="font-bold underline">Ver a despesa</span>
        </Link>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4 lg:order-2">
          {t.kind === "despesa" && reembolso && (
            <Link
              href="/beneficios"
              className="card flex flex-col gap-1 p-4 text-sm hover:border-muted"
            >
              <span className="font-bold">Reembolso do auxílio-saúde</span>
              <span>
                {STATUS_REEMBOLSO[reembolso.status].label} — elegível{" "}
                {formatBRL(reembolso.eligibleCents)}
                {reembolso.expectedDate && reembolso.status === "enviado"
                  ? `, previsto para ${formatShortDate(reembolso.expectedDate)}`
                  : ""}
              </span>
              <span className="font-bold text-accent">Ver em Benefícios</span>
            </Link>
          )}
          {t.kind === "despesa" && !reembolso && (
            <details className="card p-4">
              <summary className="cursor-pointer font-bold">
                Pedir reembolso do auxílio-saúde
              </summary>
              <p className="hint mt-2">
                Para consultas, exames e outras despesas médicas. O reembolso
                vai compensar esta despesa quando cair na conta.
              </p>
              <FormAcao
                action={pedirReembolso}
                botao="Criar pedido"
                className="mt-3"
              >
                <input type="hidden" name="expenseId" value={t.id} />
                <label className="field w-32">
                  Valor elegível
                  <input
                    name="eligible"
                    inputMode="decimal"
                    defaultValue={formatBRL(t.amountCents)
                      .replace("R$", "")
                      .trim()}
                    className="input"
                  />
                </label>
                <label className="field">
                  Já enviei ao RH em
                  <input type="date" name="sentDate" className="input" />
                </label>
              </FormAcao>
            </details>
          )}
          <section
            aria-label="Comprovantes"
            className="card flex flex-col gap-3 p-4"
          >
            <h2 className="text-base font-bold">
              Comprovantes ({anexos.length})
            </h2>
            {anexos.length > 0 && (
              <ul className="flex flex-col divide-y divide-line">
                {anexos.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 py-2">
                    <form action={abrirAnexo} className="min-w-0 grow">
                      <input type="hidden" name="id" value={a.id} />
                      <button className="flex min-h-11 w-full flex-col items-start text-left">
                        <span className="truncate text-sm font-bold text-accent">
                          {a.fileName}
                        </span>
                        <span className="text-xs text-muted">
                          {a.mimeType === "application/pdf" ? "PDF" : "Imagem"}{" "}
                          · {kb(a.sizeBytes)}
                        </span>
                      </button>
                    </form>
                    <form action={excluirAnexo}>
                      <input type="hidden" name="id" value={a.id} />
                      <button
                        aria-label={`Remover ${a.fileName}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-2"
                      >
                        <svg
                          aria-hidden="true"
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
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

          <details className="card p-4">
            <summary className="cursor-pointer text-sm font-bold text-warn-text">
              Excluir lançamento
            </summary>
            <form
              action={excluirLancamento}
              className="mt-3 flex flex-col gap-2"
            >
              <input type="hidden" name="id" value={t.id} />
              <p className="text-sm text-muted">
                Ele sai das telas e do saldo. Fica registrado no histórico de
                auditoria.
              </p>
              <button className="btn bg-warn-soft text-warn-text">
                Confirmar exclusão
              </button>
            </form>
          </details>
        </div>
        <div className="lg:order-1">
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
        </div>
      </div>
    </div>
  );
}
