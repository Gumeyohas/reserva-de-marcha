import { parseBRL } from "@/lib/money";
import type { ArquivoLido, LinhaImportada, TipoLinha } from "./types";

/** Saídas que costumam ser pagamento de fatura de cartão (viram transferência conta → cartão). */
const PAGAMENTO_FATURA = /pagamento (de )?fatura|pgto\.? fatura|pag fat|fatura (do )?cart|nu pagamentos|pagto cartao|cartao de credito/i;

function linhaDeValor(idx: number, date: string | null, description: string, valorCents: number, externalId?: string): LinhaImportada {
  const desc = description.replace(/\s+/g, " ").trim() || "Sem descrição";
  if (valorCents < 0 && PAGAMENTO_FATURA.test(desc)) {
    return {
      idx, date, description: desc, amountCents: -valorCents, kind: "transferencia", tipo: "pagamento_fatura", externalId, incluir: true,
      nota: "Parece pagamento de fatura: entra como transferência para o cartão (não é gasto).",
    };
  }
  const tipo: TipoLinha = valorCents < 0 ? "saida" : "entrada";
  return { idx, date, description: desc, amountCents: Math.abs(valorCents), kind: valorCents < 0 ? "despesa" : "receita", tipo, externalId, incluir: true };
}

// ---------------------------------------------------------------- OFX (Bradesco, Nubank conta, XP, Itaú…)

export function ehOfx(texto: string): boolean {
  return /<OFX>/i.test(texto) || /OFXHEADER/i.test(texto);
}

function tag(bloco: string, nome: string): string | null {
  const m = new RegExp(`<${nome}>([^<\\r\\n]*)`, "i").exec(bloco);
  return m ? m[1]!.trim() : null;
}

export function lerOfx(texto: string): ArquivoLido {
  const blocos = texto.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]!);
  const linhas: LinhaImportada[] = [];
  const avisos: string[] = [];
  for (const b of blocos) {
    const dt = tag(b, "DTPOSTED");
    const amt = tag(b, "TRNAMT");
    if (!dt || !amt) continue;
    const date = /^\d{8}/.test(dt) ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : null;
    const valor = Math.round(Number(amt.replace(",", ".")) * 100);
    if (!Number.isFinite(valor) || valor === 0) continue;
    const desc = [tag(b, "NAME"), tag(b, "MEMO")].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");
    linhas.push(linhaDeValor(linhas.length, date, desc, valor, tag(b, "FITID") ?? undefined));
  }
  const org = tag(texto, "ORG") ?? undefined;
  const saldo = /<LEDGERBAL>[\s\S]*?<BALAMT>([-\d.,]+)/i.exec(texto);
  if (linhas.length === 0) avisos.push("Nenhum lançamento encontrado no OFX.");
  return {
    formato: "ofx",
    contaSugerida: null,
    instituicao: org,
    linhas,
    meta: { saldoCents: saldo ? Math.round(Number(saldo[1]!.replace(",", ".")) * 100) : undefined },
    avisos,
  };
}

// ---------------------------------------------------------------- CSV (Nubank conta, Nubank cartão, genérico)

function separar(linha: string, sep: string): string[] {
  const out: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i]!;
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else aspas = !aspas;
    } else if (c === sep && !aspas) {
      out.push(atual);
      atual = "";
    } else atual += c;
  }
  out.push(atual);
  return out.map((s) => s.trim());
}

function dataCsv(s: string): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function valorCsv(s: string): number | null {
  const t = s.replace(/R\$\s?/, "").replace(/\s/g, "");
  if (/^-?\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 100);
  const neg = t.startsWith("-");
  const c = parseBRL(neg ? t.slice(1) : t);
  return c === null ? null : neg ? -c : c;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function lerCsv(texto: string): ArquivoLido {
  const linhasBrutas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (linhasBrutas.length < 2) throw new Error("CSV vazio");
  const sep = (linhasBrutas[0]!.match(/;/g)?.length ?? 0) > (linhasBrutas[0]!.match(/,/g)?.length ?? 0) ? ";" : ",";
  const cab = separar(linhasBrutas[0]!, sep).map(norm);
  const col = (...nomes: string[]) => cab.findIndex((c) => nomes.some((n) => c === n || c.includes(n)));
  const iData = col("data", "date");
  const iValor = col("valor", "amount", "value", "quantia");
  const iDesc = col("descricao", "description", "title", "historico", "lancamento", "estabelecimento");
  const iId = col("identificador", "id");
  if (iData < 0 || iValor < 0) throw new Error("Não encontrei as colunas de data e valor no CSV");
  // CSV de cartão Nubank (date,title,amount): valor positivo é compra
  const ehCartaoNubank = cab.join(",") === "date,title,amount";

  const linhas: LinhaImportada[] = [];
  for (const bruta of linhasBrutas.slice(1)) {
    const c = separar(bruta, sep);
    const date = dataCsv(c[iData] ?? "");
    let valor = valorCsv(c[iValor] ?? "");
    if (valor === null || valor === 0) continue;
    if (ehCartaoNubank) valor = -valor;
    linhas.push(linhaDeValor(linhas.length, date, iDesc >= 0 ? (c[iDesc] ?? "") : "", valor, iId >= 0 && iId !== iDesc ? c[iId] : undefined));
  }
  return {
    formato: "csv",
    contaSugerida: ehCartaoNubank ? "cartao_credito" : null,
    linhas,
    meta: {},
    avisos: linhas.length === 0 ? ["Nenhum lançamento encontrado no CSV."] : [],
  };
}

/** Decodifica texto de banco: UTF-8, ou Latin-1 (comum em arquivos do Bradesco e Itaú). */
export function decodificar(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("�") ? new TextDecoder("latin1").decode(bytes) : utf8;
}
