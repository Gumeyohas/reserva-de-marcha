import type { TransactionKind } from "@/db/schema";

/**
 * Regras contábeis das movimentações (puras, testáveis).
 *
 * - Receita: entra na conta (accountId).
 * - Despesa: sai da conta. Em cartão de crédito aumenta a dívida — a compra é a despesa.
 * - Transferência: sai de accountId e entra em toAccountId. NUNCA é receita nem despesa.
 *   Pagar a fatura do cartão é transferência (corrente → cartão): liquida a dívida sem contar gasto de novo.
 * - Só lançamentos com status "pago" mexem no saldo.
 */
export interface Movimento {
  kind: TransactionKind;
  accountId: string;
  toAccountId: string | null;
  amountCents: number;
  status: "pago" | "pendente";
}

/** Efeito do lançamento no saldo de uma conta específica (centavos, com sinal). */
export function efeitoNaConta(m: Movimento, contaId: string): number {
  if (m.status !== "pago") return 0;
  if (m.kind === "receita") return m.accountId === contaId ? m.amountCents : 0;
  if (m.kind === "despesa") return m.accountId === contaId ? -m.amountCents : 0;
  let efeito = 0;
  if (m.accountId === contaId) efeito -= m.amountCents;
  if (m.toAccountId === contaId) efeito += m.amountCents;
  return efeito;
}

export interface TotaisPeriodo {
  receitasCents: number;
  despesasCents: number;
  transferidoCents: number;
}

/** Totais do período. Transferências ficam separadas e não contam como gasto nem como ganho. */
export function totalizar(movs: Pick<Movimento, "kind" | "amountCents">[]): TotaisPeriodo {
  const t: TotaisPeriodo = { receitasCents: 0, despesasCents: 0, transferidoCents: 0 };
  for (const m of movs) {
    if (m.kind === "receita") t.receitasCents += m.amountCents;
    else if (m.kind === "despesa") t.despesasCents += m.amountCents;
    else t.transferidoCents += m.amountCents;
  }
  return t;
}

export const KIND_LABEL: Record<TransactionKind, string> = {
  receita: "Receita",
  despesa: "Despesa",
  transferencia: "Transferência",
};

export const PAYMENT_LABEL = {
  pix: "Pix",
  debito: "Débito",
  credito: "Crédito",
  dinheiro: "Dinheiro",
  boleto: "Boleto",
  transferencia: "TED/DOC",
  beneficio: "Benefício (VR/VT)",
  outro: "Outro",
} as const;
