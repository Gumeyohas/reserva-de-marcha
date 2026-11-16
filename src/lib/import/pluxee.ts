import { iso, MESES_LONGOS, valorBR, type ArquivoLido, type LinhaImportada } from "./types";

/** Extrato do app Pluxee (Refeição) em PDF. */
export function ehExtratoPluxee(linhas: string[]): boolean {
  return linhas.some((l) => /^Pluxee$/.test(l.trim())) && linhas.some((l) => /Compra no Refeição|Refeição •/.test(l));
}

const DATA = new RegExp(`^(\\d{1,2}) (${MESES_LONGOS.join("|")}) (\\d{4})$`, "i");
const ITEM = /^(.+?) \| ([+\-−]R\$ ?[\d.]+,\d{2})$/;

export function lerExtratoPluxee(linhas: string[]): ArquivoLido {
  const resultado: LinhaImportada[] = [];
  let dataAtual: string | null = null;
  const saldoIdx = linhas.findIndex((l) => /Saldo disponível/.test(l));
  const saldoLinha = linhas.slice(saldoIdx, saldoIdx + 4).find((l) => /^R\$/.test(l.trim()));
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]!.trim();
    const d = DATA.exec(l);
    if (d) {
      dataAtual = iso(Number(d[3]), MESES_LONGOS.indexOf(d[2]!.toLowerCase()) + 1, Number(d[1]));
      continue;
    }
    const m = ITEM.exec(l);
    if (!m) continue;
    const valor = valorBR(m[2]!)!;
    const desc = m[1]!.trim();
    const proxima = linhas[i + 1] ?? "";
    if (valor > 0) {
      resultado.push({
        idx: resultado.length, date: dataAtual, description: /Disponibilizacao De Beneficio/i.test(desc) ? "Crédito do VR (Pluxee)" : desc,
        amountCents: valor, kind: "receita", tipo: "credito_beneficio", incluir: true,
      });
    } else {
      resultado.push({
        idx: resultado.length, date: dataAtual, description: desc, amountCents: -valor, kind: "despesa", tipo: "compra", incluir: true,
        nota: /Compra no Refeição/.test(proxima) ? undefined : "Tipo de movimento não reconhecido: confira.",
      });
    }
  }
  return {
    formato: "pluxee",
    contaSugerida: "vale_refeicao",
    instituicao: "Pluxee",
    linhas: resultado,
    meta: { saldoCents: saldoLinha ? (valorBR(saldoLinha) ?? undefined) : undefined },
    avisos: resultado.length === 0 ? ["Nenhum movimento encontrado no extrato."] : [],
  };
}
