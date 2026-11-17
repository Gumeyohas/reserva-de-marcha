/** Contas do orçamento mensal. Tudo em centavos. */

export type Situacao = "ok" | "perto" | "passou" | "sem-limite";

/** A partir de 80% do limite o app avisa que está perto. */
export const LIMIAR_ALERTA = 0.8;

export function situacao(usadoCents: number, limiteCents: number | null): Situacao {
  if (!limiteCents) return "sem-limite";
  if (usadoCents > limiteCents) return "passou";
  if (usadoCents >= limiteCents * LIMIAR_ALERTA) return "perto";
  return "ok";
}

export function diasNoMes(mes: string): number {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Projeção do fechamento do mês no ritmo atual: usado ÷ dias passados × dias do mês.
 * Mês passado: o próprio valor usado. Mês futuro: nada a projetar.
 */
export function projecao(usadoCents: number, mes: string, hoje: string): number {
  const mesHoje = hoje.slice(0, 7);
  if (mes < mesHoje) return usadoCents;
  if (mes > mesHoje) return usadoCents;
  const dia = Number(hoje.slice(8, 10));
  return Math.round((usadoCents / dia) * diasNoMes(mes));
}

export function percentual(usadoCents: number, limiteCents: number | null): number | null {
  if (!limiteCents) return null;
  return Math.round((usadoCents / limiteCents) * 100);
}

/**
 * Quanto dá para guardar sem mexer em dinheiro já comprometido:
 * o menor entre a meta e o saldo projetado para o fim do mês (nunca negativo).
 */
export function poupancaPossivel(metaCents: number, saldoProjetadoCents: number): number {
  return Math.max(0, Math.min(metaCents, saldoProjetadoCents));
}
