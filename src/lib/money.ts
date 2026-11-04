/** Valores monetários são sempre inteiros em centavos. */

const formatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(cents: number): string {
  // Intl usa espaço não separável; normaliza para espaço comum
  return formatter.format(cents / 100).replace(/ /g, " ");
}

/**
 * Converte texto digitado em centavos. Aceita "1.234,56", "R$ 1.234,56", "1234.56", "-50", "50,5".
 * Retorna null quando o texto não é um valor válido (nunca adivinha).
 */
export function parseBRL(input: string): number | null {
  let s = input.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (s === "") return null;
  let negative = false;
  if (s.startsWith("-") || s.startsWith("−")) {
    negative = true;
    s = s.slice(1);
  }
  let normalized: string;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+(,\d{1,2})?$/.test(s)) {
    // Formato brasileiro: ponto de milhar, vírgula decimal
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    // Ponto decimal (ex.: exportações CSV)
    normalized = s;
  } else {
    return null;
  }
  const [whole = "0", frac = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}
