/** Tipos comuns da importação de faturas e extratos. */

export type Formato = "nubank_fatura" | "pluxee" | "ofx" | "csv";

export type TipoLinha =
  | "compra"
  | "parcela"
  | "estorno"
  | "tarifa"
  | "pagamento_fatura"
  | "credito_beneficio"
  | "operacao_credito"
  | "entrada"
  | "saida";

export interface LinhaImportada {
  /** Posição no arquivo (para ordenação e para separar lançamentos idênticos no mesmo dia). */
  idx: number;
  /** AAAA-MM-DD, ou null se o arquivo não informa a data (nunca inventamos). */
  date: string | null;
  description: string;
  amountCents: number;
  kind: "despesa" | "receita" | "transferencia";
  tipo: TipoLinha;
  parcela?: { atual: number; total: number; descricaoBase: string };
  /** Data que aparece na fatura (para achar a fatura de uma parcela antiga, cuja data da compra não vem). */
  dataNaFatura?: string;
  /** Identificador do banco (OFX FITID), quando existe. */
  externalId?: string;
  /** Vem marcada para importar? Linhas que podem duplicar ou exigem decisão vêm desmarcadas. */
  incluir: boolean;
  nota?: string;
}

export interface ArquivoLido {
  formato: Formato;
  /** Tipo de conta esperado para este arquivo (null = o usuário escolhe). */
  contaSugerida: "cartao_credito" | "vale_refeicao" | null;
  instituicao?: string;
  linhas: LinhaImportada[];
  meta: {
    periodo?: string;
    vencimento?: string;
    /** Fatura (mês de fechamento AAAA-MM) a que o arquivo se refere. */
    faturaMes?: string;
    totalCents?: number;
    saldoCents?: number;
  };
  avisos: string[];
}

export const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
export const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "R$ 1.234,56", "−R$ 2.950,00", "-R$ 14,40", "+R$ 1.980,00" → centavos com sinal. */
export function valorBR(texto: string): number | null {
  const m = /([+\-−])?\s*R\$\s*([\d.]+),(\d{2})/.exec(texto);
  if (!m) return null;
  const cents = Number(m[2]!.replace(/\./g, "")) * 100 + Number(m[3]);
  return m[1] === "-" || m[1] === "−" ? -cents : cents;
}

export function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
