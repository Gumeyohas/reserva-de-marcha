import { iso, MESES_CURTOS, valorBR, type ArquivoLido, type LinhaImportada } from "./types";

/**
 * Fatura do cartão Nubank em PDF. Recebe as linhas do PDF com as colunas separadas por " | ".
 * Ex.: "28 SET | •••• 0835 | Sympla*Agencia Levels - Parcela 2/3 | R$ 400,40"
 */
export function ehFaturaNubank(linhas: string[]): boolean {
  const texto = linhas.join("\n");
  return /\bFATURA \d{2} [A-Z]{3} \d{4}\b/.test(texto) && /TRANSAÇÕES/.test(texto) && /Nu Pagamentos|Nubank|nubank/.test(texto);
}

const LINHA = /^(\d{2}) ([A-Z]{3}) \| (?:•+ ?\d{4} \| )?(.+?) \| ([+\-−]?R\$ ?[\d.]+,\d{2})$/;

export function lerFaturaNubank(linhas: string[]): ArquivoLido {
  const texto = linhas.join("\n");
  const avisos: string[] = [];
  const venc = /FATURA (\d{2}) ([A-Z]{3}) (\d{4})/.exec(texto);
  if (!venc) throw new Error("Não encontrei a data de vencimento da fatura");
  const mesVenc = MESES_CURTOS.indexOf(venc[2]!) + 1;
  const anoVenc = Number(venc[3]);
  // Data da transação: meses depois do vencimento são do ano anterior (fatura de janeiro tem compras de dezembro)
  const anoDe = (mes: number) => (mes > mesVenc ? anoVenc - 1 : anoVenc);

  const periodo = /Período vigente: (\d{2} [A-Z]{3}) a (\d{2}) ([A-Z]{3})/.exec(texto);
  let faturaMes: string | undefined;
  if (periodo) {
    const mesFim = MESES_CURTOS.indexOf(periodo[3]!) + 1;
    faturaMes = `${anoDe(mesFim)}-${String(mesFim).padStart(2, "0")}`;
  }
  // "Total a pagar | R$ X" do resumo (a simulação de parcelamento tem duas colunas e não serve)
  const totalLinha = linhas.find((l) => /^Total a pagar \| R\$ ?[\d.]+,\d{2}$/.test(l));
  const totalCents = totalLinha ? (valorBR(totalLinha) ?? undefined) : undefined;

  const resultado: LinhaImportada[] = [];
  let emTransacoes = false;
  for (const linha of linhas) {
    if (/^TRANSAÇÕES/.test(linha)) emTransacoes = true;
    if (!emTransacoes) continue;
    const m = LINHA.exec(linha);
    if (!m) continue;
    const mes = MESES_CURTOS.indexOf(m[2]!) + 1;
    if (mes < 1) continue;
    const date = iso(anoDe(mes), mes, Number(m[1]));
    const desc = m[3]!.trim();
    const valor = valorBR(m[4]!)!;
    resultado.push(linhaCartaoNubank(resultado.length, date, desc, valor));
  }

  if (resultado.length === 0) avisos.push("Nenhum lançamento encontrado na fatura.");
  if (totalCents !== undefined) {
    const soma = resultado
      .filter((l) => l.tipo !== "pagamento_fatura")
      .reduce((s, l) => s + (l.kind === "receita" ? -l.amountCents : l.amountCents), 0);
    if (Math.abs(soma - totalCents) > 2) {
      avisos.push(`A soma dos lançamentos lidos (${(soma / 100).toFixed(2)}) não bate com o total da fatura (${(totalCents / 100).toFixed(2)}). Confira antes de importar.`);
    }
  }
  return {
    formato: "nubank_fatura",
    contaSugerida: "cartao_credito",
    instituicao: "Nubank",
    linhas: resultado,
    meta: { periodo: periodo ? `${periodo[1]} a ${periodo[2]} ${periodo[3]}` : undefined, vencimento: iso(anoVenc, mesVenc, Number(venc[1])), faturaMes, totalCents },
    avisos,
  };
}

/**
 * Classifica uma linha de cartão Nubank (PDF ou CSV). `valor` positivo = compra; negativo = crédito.
 * `date` é a data que aparece na fatura (numa parcela antiga, é a do ciclo, não a da compra).
 */
export function linhaCartaoNubank(idx: number, date: string | null, descBruta: string, valor: number): LinhaImportada {
  const desc = descBruta.replace(/\s+/g, " ").trim();
  const parcela = / - (?:Parcela )?(\d{1,2})\/(\d{1,2})$/.exec(desc);
  if (/^Pagamento (em \d{2} [A-Z]{3}|recebido)/i.test(desc)) {
    return {
      idx, date, description: "Pagamento da fatura anterior", amountCents: Math.abs(valor), kind: "transferencia", tipo: "pagamento_fatura", incluir: false,
      nota: "Pagamento da fatura: importe pelo extrato da conta de onde saiu o dinheiro, para não contar duas vezes.",
    };
  }
  if (/^Limite convertido em saldo/i.test(desc)) {
    return {
      idx, date, description: desc, amountCents: Math.abs(valor), kind: "despesa", tipo: "operacao_credito", incluir: false,
      nota: "Crédito transformado em saldo na conta: o dinheiro foi para a conta Nubank e a dívida ficou no cartão. Não é gasto; lance como transferência cartão → conta.",
    };
  }
  if (/^IOF de /.test(desc)) return { idx, date, description: desc.replace(/"/g, ""), amountCents: Math.abs(valor), kind: "despesa", tipo: "tarifa", incluir: true };
  if (valor < 0) return { idx, date, description: desc, amountCents: -valor, kind: "receita", tipo: "estorno", incluir: true, nota: "Estorno/crédito no cartão: abate a fatura." };
  if (parcela && Number(parcela[2]) >= 2 && Number(parcela[1]) <= Number(parcela[2])) {
    const atual = Number(parcela[1]);
    const total = Number(parcela[2]);
    const base = desc.slice(0, parcela.index).trim();
    return {
      idx,
      // A data na fatura de uma parcela antiga é a do ciclo, não a da compra: não vira data da compra
      date: atual === 1 ? date : null,
      dataNaFatura: date ?? undefined,
      description: base,
      amountCents: valor,
      kind: "despesa",
      tipo: "parcela",
      parcela: { atual, total, descricaoBase: base },
      incluir: true,
      nota: atual === 1 ? `Compra parcelada em ${total}x` : `Parcela ${atual}/${total}: vira um parcelamento com ${atual - 1} parcela(s) já paga(s) antes do app`,
    };
  }
  return { idx, date, description: desc, amountCents: valor, kind: "despesa", tipo: "compra", incluir: true };
}
