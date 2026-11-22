import type { AccountType } from "@/db/schema";

/**
 * Grupos de conta. Só o grupo "livre" (corrente, salário, poupança, espécie) entra no "dinheiro disponível".
 * Benefícios (VR, VT, auxílio-saúde) têm controle próprio e nunca se misturam ao dinheiro livre.
 */
export type AccountGroup = "livre" | "credito" | "beneficio" | "investimento" | "terceiros";

export const ACCOUNT_TYPES: Record<AccountType, { label: string; group: AccountGroup; short: string }> = {
  corrente: { label: "Conta corrente", group: "livre", short: "Corrente" },
  salario: { label: "Conta salário", group: "livre", short: "Salário" },
  poupanca: { label: "Poupança", group: "livre", short: "Poupança" },
  dinheiro: { label: "Dinheiro em espécie", group: "livre", short: "Dinheiro" },
  cartao_credito: { label: "Cartão de crédito", group: "credito", short: "Cartão" },
  vale_refeicao: { label: "Vale-refeição (VR)", group: "beneficio", short: "VR" },
  vale_transporte: { label: "Vale-transporte (VT)", group: "beneficio", short: "VT" },
  auxilio_saude: { label: "Auxílio-saúde (reembolso)", group: "beneficio", short: "Saúde" },
  investimento: { label: "Investimentos", group: "investimento", short: "Investimento" },
  terceiros: { label: "Conta de outra pessoa", group: "terceiros", short: "De outra pessoa" },
};

export const ACCOUNT_GROUP_LABEL: Record<AccountGroup, string> = {
  livre: "Dinheiro livre",
  credito: "Cartões de crédito",
  beneficio: "Benefícios",
  investimento: "Investimentos",
  terceiros: "Contas de outras pessoas",
};

export function accountGroup(type: AccountType): AccountGroup {
  return ACCOUNT_TYPES[type].group;
}

export interface BalanceInput {
  type: AccountType;
  balanceCents: number;
  archived?: boolean;
}

export interface BalanceSummary {
  /** Dinheiro efetivamente disponível em conta (corrente, poupança, espécie). */
  livreCents: number;
  /** Saldos de benefícios por tipo. Não entram no dinheiro livre. */
  beneficiosCents: Partial<Record<AccountType, number>>;
  investidoCents: number;
  /** Saldo devedor dos cartões (valor positivo = dívida). */
  cartaoDevedorCents: number;
}

/**
 * Soma saldos por grupo. Cartão de crédito guarda saldo negativo quando há dívida;
 * aqui ele é reportado como dívida positiva, separado do dinheiro livre.
 */
export function summarizeBalances(accounts: BalanceInput[]): BalanceSummary {
  const summary: BalanceSummary = { livreCents: 0, beneficiosCents: {}, investidoCents: 0, cartaoDevedorCents: 0 };
  for (const a of accounts) {
    if (a.archived) continue;
    switch (accountGroup(a.type)) {
      case "livre":
        summary.livreCents += a.balanceCents;
        break;
      case "beneficio":
        summary.beneficiosCents[a.type] = (summary.beneficiosCents[a.type] ?? 0) + a.balanceCents;
        break;
      case "investimento":
        summary.investidoCents += a.balanceCents;
        break;
      case "credito":
        summary.cartaoDevedorCents += -a.balanceCents;
        break;
      case "terceiros":
        // Dinheiro de outra pessoa: não entra em nenhum total
        break;
    }
  }
  return summary;
}
