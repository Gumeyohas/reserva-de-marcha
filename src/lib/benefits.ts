import { firstBusinessDay } from "./dates";
import type { ReimbursementStatus } from "@/db/schema";

/** Último dia do mês para mandar a documentação ao RH e receber no próximo salário. */
export const DIA_LIMITE_RH = 20;

/**
 * Previsão do reembolso: enviado ao RH até o dia 20 → cai no salário seguinte
 * (1º dia útil do mês seguinte). Depois do dia 20 → no salário do mês subsequente.
 */
export function previsaoReembolso(envio: string): string {
  const [y, m, d] = envio.split("-").map(Number) as [number, number, number];
  const pula = d <= DIA_LIMITE_RH ? 1 : 2;
  const idx = y * 12 + (m - 1) + pula;
  return firstBusinessDay(Math.floor(idx / 12), (idx % 12) + 1);
}

/** Prazo para enviar ao RH e entrar no próximo salário, a partir de hoje. */
export function prazoRH(hoje: string): string {
  const [y, m, d] = hoje.split("-").map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + (d <= DIA_LIMITE_RH ? 0 : 1);
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-${DIA_LIMITE_RH}`;
}

export const STATUS_REEMBOLSO: Record<ReimbursementStatus, { label: string; tom: "warn" | "accent" | "muted" | "ok" }> = {
  a_enviar: { label: "Falta enviar ao RH", tom: "warn" },
  enviado: { label: "Enviado, aguardando", tom: "accent" },
  recebido: { label: "Recebido", tom: "ok" },
  negado: { label: "Negado", tom: "muted" },
};

/** Próxima recarga de um benefício que carrega todo dia `dia` (ex.: VR no dia 20). */
export function proximaRecarga(hoje: string, dia: number): string {
  const [y, m, d] = hoje.split("-").map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + (d < dia ? 0 : 1);
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
