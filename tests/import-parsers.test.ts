import { describe, expect, it } from "vitest";
import { decodificar, ehOfx, lerCsv, lerOfx } from "@/lib/import/bancos";
import { ehFaturaNubank, lerFaturaNubank } from "@/lib/import/nubank";
import { ehExtratoPluxee, lerExtratoPluxee } from "@/lib/import/pluxee";

// Amostras sintéticas no mesmo formato dos arquivos reais (sem dados reais no repositório)
const fatura = [
  "Olá, Fulano.",
  "Data de vencimento: 05 JAN 2027",
  "Período vigente: 28 NOV a 28 DEZ",
  "FULANO DE TAL",
  "FATURA 05 JAN 2027 | EMISSÃO E ENVIO 29 DEZ 2026",
  "Total a pagar | R$ 1.000,00 | R$ 1.100,00",
  "RESUMO DA FATURA ATUAL",
  "Total a pagar | R$ 561,30",
  "Nu Pagamentos S.A.",
  "TRANSAÇÕES | DE 28 NOV A 28 DEZ",
  "Fulano | R$ 600,00",
  "28 NOV | •••• 1234 | Loja X - Parcela 3/10 | R$ 100,00",
  "02 DEZ | •••• 1234 | Mercado Y | R$ 250,50",
  "05 DEZ | •••• 1234 | Loja Z - Parcela 1/3 | R$ 200,00",
  "09 DEZ | •••• 1234 | Servico Internacional | R$ 20,00",
  "BRL 20.00 = USD 4.00",
  '09 DEZ | IOF de "Servico Internacional" | R$ 0,80',
  "10 DEZ | •••• 1234 | Estorno Mercado Y | −R$ 10,00",
  "Pagamentos e Financiamentos | -R$ 900,00",
  "01 DEZ | Pagamento em 01 DEZ | −R$ 900,00",
];

describe("fatura Nubank", () => {
  const f = lerFaturaNubank(fatura);
  it("detecta o formato", () => {
    expect(ehFaturaNubank(fatura)).toBe(true);
    expect(ehFaturaNubank(["Pluxee", "Compra no Refeição"])).toBe(false);
  });
  it("ano certo na virada (compras de novembro/dezembro em fatura de janeiro)", () => {
    expect(f.meta).toMatchObject({ vencimento: "2027-01-05", faturaMes: "2026-12", totalCents: 56130 });
    expect(f.linhas.find((l) => l.description === "Mercado Y")?.date).toBe("2026-12-02");
  });
  it("parcelas antigas sem data de compra; 1ª parcela com data", () => {
    const antiga = f.linhas.find((l) => l.description === "Loja X")!;
    expect(antiga).toMatchObject({ tipo: "parcela", date: null, parcela: { atual: 3, total: 10 }, amountCents: 10000 });
    expect(f.linhas.find((l) => l.description === "Loja Z")).toMatchObject({ date: "2026-12-05", parcela: { atual: 1, total: 3 } });
  });
  it("estorno vira crédito no cartão", () => {
    expect(f.linhas.find((l) => l.tipo === "estorno")).toMatchObject({ kind: "receita", amountCents: 1000 });
  });
  it("IOF vira tarifa; pagamento vem desmarcado como transferência", () => {
    expect(f.linhas.find((l) => l.tipo === "tarifa")).toMatchObject({ amountCents: 80, description: "IOF de Servico Internacional" });
    expect(f.linhas.find((l) => l.tipo === "pagamento_fatura")).toMatchObject({ kind: "transferencia", incluir: false, amountCents: 90000 });
  });
  it("confere a soma com o total da fatura", () => {
    expect(f.avisos).toEqual([]);
    const errada = lerFaturaNubank(fatura.map((l) => l.replace("Total a pagar | R$ 561,30", "Total a pagar | R$ 999,99")));
    expect(errada.avisos[0]).toMatch(/não bate/);
  });
});

describe("extrato Pluxee", () => {
  const linhas = [
    "Pluxee", "Refeição", "Saldo disponível", "Extrato atualizado em 04/11/2026 08:19", "R$ 890,83",
    "3 novembro 2026", "Cafe A | -R$ 14,40", "Compra no Refeição • 09:15",
    "21 outubro 2026", "Lanchonete B | -R$ 42,90", "Compra no Refeição • 14:09",
    "Disponibilizacao De Beneficio Online (credito) | +R$ 2.142,05", "Refeição • 00:00",
    "PDF gerado em 04/11/2026 08:19",
  ];
  it("lê compras, crédito e saldo", () => {
    expect(ehExtratoPluxee(linhas)).toBe(true);
    const x = lerExtratoPluxee(linhas);
    expect(x.meta.saldoCents).toBe(89083);
    expect(x.linhas.map((l) => [l.date, l.kind, l.amountCents])).toEqual([
      ["2026-11-03", "despesa", 1440],
      ["2026-10-21", "despesa", 4290],
      ["2026-10-21", "receita", 214205],
    ]);
    expect(x.linhas[2]!.description).toBe("Crédito do VR (Pluxee)");
  });
});

describe("OFX e CSV", () => {
  const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0237</BANKID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261103120000[-3:BRT]<TRNAMT>3800.00<FITID>A1<MEMO>SALARIO RJPREV</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-4243.84<FITID>A2<MEMO>PAGAMENTO FATURA NUBANK</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261106<TRNAMT>-70,00<FITID>A3<NAME>PIX ENVIADO<MEMO>RAMOS</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1486.16</BALAMT></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  it("OFX: entradas, saídas, pagamento de fatura e saldo", () => {
    expect(ehOfx(ofx)).toBe(true);
    const r = lerOfx(ofx);
    expect(r.linhas.map((l) => [l.date, l.kind, l.tipo, l.amountCents, l.externalId])).toEqual([
      ["2026-11-03", "receita", "entrada", 380000, "A1"],
      ["2026-11-05", "transferencia", "pagamento_fatura", 424384, "A2"],
      ["2026-11-06", "despesa", "saida", 7000, "A3"],
    ]);
    expect(r.linhas[2]!.description).toBe("PIX ENVIADO · RAMOS");
    expect(r.meta.saldoCents).toBe(148616);
  });
  it("CSV da conta Nubank (Data,Valor,Identificador,Descrição)", () => {
    const r = lerCsv('Data,Valor,Identificador,Descrição\n05/11/2026,-4243.84,abc,"Pagamento de fatura"\n06/11/2026,-70.00,def,"Transferência enviada pelo Pix - RAMOS"\n01/11/2026,3800,ghi,Salário');
    expect(r.linhas.map((l) => [l.date, l.kind, l.amountCents, l.externalId])).toEqual([
      ["2026-11-05", "transferencia", 424384, "abc"],
      ["2026-11-06", "despesa", 7000, "def"],
      ["2026-11-01", "receita", 380000, "ghi"],
    ]);
  });
  it("CSV do cartão Nubank (date,title,amount): positivo é compra", () => {
    const r = lerCsv("date,title,amount\n2026-11-10,Padaria,12.50\n2026-11-05,Pagamento recebido,-500.00");
    expect(r.contaSugerida).toBe("cartao_credito");
    expect(r.linhas.map((l) => [l.kind, l.amountCents])).toEqual([["despesa", 1250], ["receita", 50000]]);
  });
  it("CSV com ponto e vírgula, valor brasileiro e Latin-1", () => {
    const bytes = new Uint8Array([...Buffer.from("Data;Histórico;Valor\n03/11/2026;Padaria São José;-1.234,56\n", "latin1")]);
    const r = lerCsv(decodificar(bytes));
    expect(r.linhas[0]).toMatchObject({ date: "2026-11-03", description: "Padaria São José", amountCents: 123456, kind: "despesa" });
  });
});
