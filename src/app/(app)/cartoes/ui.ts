import { mesDeVencimento, type SituacaoFatura } from "@/lib/card";

export function nomeFatura(mes: string, curto = false): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1, 15));
  if (curto) return new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(d).replace(".", "");
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Nome da fatura como o banco usa: pelo mês de VENCIMENTO ("fatura de dezembro" vence em dezembro). */
export function nomeFaturaDoCartao(card: { closingDay: number; dueDay: number }, fatura: string, curto = false): string {
  return nomeFatura(mesDeVencimento(fatura, card.closingDay, card.dueDay), curto);
}

export const SITUACAO: Record<SituacaoFatura, { label: string; hero: string; claro: string }> = {
  aberta: { label: "Aberta", hero: "bg-white/10 text-mint", claro: "bg-accent-soft text-accent-strong" },
  parcial: { label: "Paga em parte", hero: "bg-warn-soft text-warn-text", claro: "bg-warn-soft text-warn-text" },
  fechada: { label: "Fechada · a pagar", hero: "bg-warn-soft text-warn-text", claro: "bg-warn-soft text-warn-text" },
  vencida: { label: "Vencida", hero: "bg-warn text-white", claro: "bg-warn text-white" },
  paga: { label: "Paga", hero: "bg-white/10 text-hero-text", claro: "bg-surface-2 text-muted" },
  futura: { label: "Futura", hero: "bg-white/10 text-hero-muted", claro: "bg-surface-2 text-muted" },
};
