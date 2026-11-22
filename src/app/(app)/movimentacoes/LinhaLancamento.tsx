import Link from "next/link";
import { PAYMENT_LABEL } from "@/lib/ledger";
import { formatBRL } from "@/lib/money";
import type { TransactionRow } from "@/server/transactions";

function sinal(t: TransactionRow) {
  if (t.accountType === "terceiros" && t.kind === "despesa") return { texto: `− ${formatBRL(t.amountCents)}`, cor: "text-muted" };
  if (t.reimbursesId) return { texto: `+ ${formatBRL(t.amountCents)}`, cor: "text-muted" };
  if (t.kind === "receita") return { texto: `+ ${formatBRL(t.amountCents)}`, cor: "text-accent" };
  if (t.kind === "despesa") return { texto: `− ${formatBRL(t.amountCents)}`, cor: "" };
  return { texto: formatBRL(t.amountCents), cor: "text-muted" };
}

function iniciais(s: string) {
  return s
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/**
 * Uma linha de lançamento. No computador (lg) vira linha de tabela com categoria e conta em colunas;
 * `compacto` mantém o formato de lista (usado no Início).
 */
export function LinhaLancamento({ t, compacto = false }: { t: TransactionRow; compacto?: boolean }) {
  const s = sinal(t);
  const aConfirmar = t.confirmation === "a_confirmar";
  const transfer = t.kind === "transferencia";
  const categoria = t.reimbursesId ? "Reembolso" : transfer ? "Transferência" : (t.categoryName ?? "Sem categoria");
  const conta = transfer ? `${t.accountName} → ${t.toAccountName}` : t.accountName;
  const nota = t.accountType === "terceiros" ? "Pago por outra pessoa: fora das suas despesas" : t.reimbursesId ? "Compensa a despesa, não é receita" : transfer ? "Não conta como gasto" : t.paymentMethod ? PAYMENT_LABEL[t.paymentMethod] : null;
  const grade = compacto ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto] lg:grid-cols-[auto_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto]";
  return (
    <li>
      <Link href={`/movimentacoes/${t.id}`} className={`grid items-center gap-x-4 px-4 py-3 hover:bg-surface-2/60 ${grade}`}>
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 items-center justify-center rounded-xl text-[13px] font-extrabold ${aConfirmar ? "bg-warn-soft text-warn-text" : "bg-surface-2"}`}
          style={!aConfirmar && t.categoryColor ? { boxShadow: `inset 0 -3px 0 ${t.categoryColor}` } : undefined}
        >
          {transfer ? "⇄" : t.reimbursesId ? "↺" : iniciais(t.description) || "?"}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[15px] font-bold">{t.description}</span>
          <span className={`truncate text-xs ${aConfirmar ? "font-semibold text-warn-text" : "text-muted"} ${compacto ? "" : "lg:hidden"}`}>
            {aConfirmar && "A confirmar — "}
            {categoria} — {conta}
          </span>
          {!compacto && (aConfirmar || nota) && (
            <span className={`hidden w-fit rounded-md px-1.5 py-0.5 text-[11px] font-bold lg:inline ${aConfirmar ? "bg-warn-soft text-warn-text" : "bg-surface-2 text-muted"}`}>
              {aConfirmar ? "A confirmar" : nota}
            </span>
          )}
        </span>
        {!compacto && (
          <>
            <span className="hidden min-w-0 items-center gap-2 text-sm lg:flex">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-sm" style={{ background: t.categoryColor ?? "var(--muted)" }} />
              <span className="truncate">{categoria}</span>
            </span>
            <span className="hidden truncate text-sm text-muted lg:block">{conta}</span>
          </>
        )}
        <span className="flex flex-col items-end">
          <span className={`whitespace-nowrap text-[15px] font-extrabold ${s.cor}`}>{s.texto}</span>
          <span className="flex gap-1 text-[11px] text-muted">
            {t.status === "pendente" && <span>pendente</span>}
            {t.recurring && <span>recorrente</span>}
            {t.anexos > 0 && <span aria-label={`${t.anexos} comprovante(s)`}>📎{t.anexos}</span>}
          </span>
        </span>
      </Link>
    </li>
  );
}
