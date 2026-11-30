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
    "Pluxee", "Refeição", "Saldo disponível", "Extrato atualizado em 04/11/2026 08:19", "R$ 640,27",
    "3 novembro 2026", "Cafe A | -R$ 14,40", "Compra no Refeição • 09:15",
    "21 outubro 2026", "Lanchonete B | -R$ 35,80", "Compra no Refeição • 14:09",
    "Disponibilizacao De Beneficio Online (credito) | +R$ 1.980,00", "Refeição • 00:00",
    "PDF gerado em 04/11/2026 08:19",
  ];
  it("lê compras, crédito e saldo", () => {
    expect(ehExtratoPluxee(linhas)).toBe(true);
    const x = lerExtratoPluxee(linhas);
    expect(x.meta.saldoCents).toBe(64027);
    expect(x.linhas.map((l) => [l.date, l.kind, l.amountCents])).toEqual([
      ["2026-11-03", "despesa", 1440],
      ["2026-10-21", "despesa", 3580],
      ["2026-10-21", "receita", 198000],
    ]);
    expect(x.linhas[2]!.description).toBe("Crédito do VR (Pluxee)");
  });
});

describe("OFX e CSV", () => {
  const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0237</BANKID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261103120000[-3:BRT]<TRNAMT>4100.00<FITID>A1<MEMO>SALARIO EMPRESA</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-2468.13<FITID>A2<MEMO>PAGAMENTO FATURA NUBANK</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261106<TRNAMT>-70,00<FITID>A3<NAME>PIX ENVIADO<MEMO>RAMOS</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1486.16</BALAMT></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  it("OFX: entradas, saídas, pagamento de fatura e saldo", () => {
    expect(ehOfx(ofx)).toBe(true);
    const r = lerOfx(ofx);
    expect(r.linhas.map((l) => [l.date, l.kind, l.tipo, l.amountCents, l.externalId])).toEqual([
      ["2026-11-03", "receita", "entrada", 410000, "A1"],
      ["2026-11-05", "transferencia", "pagamento_fatura", 246813, "A2"],
      ["2026-11-06", "despesa", "saida", 7000, "A3"],
    ]);
    expect(r.linhas[2]!.description).toBe("PIX ENVIADO · RAMOS");
    expect(r.meta.saldoCents).toBe(148616);
  });
  it("CSV da conta Nubank (Data,Valor,Identificador,Descrição)", () => {
    const r = lerCsv('Data,Valor,Identificador,Descrição\n05/11/2026,-2468.13,abc,"Pagamento de fatura"\n06/11/2026,-70.00,def,"Transferência enviada pelo Pix - RAMOS"\n01/11/2026,4100,ghi,Salário');
    expect(r.linhas.map((l) => [l.date, l.kind, l.amountCents, l.externalId])).toEqual([
      ["2026-11-05", "transferencia", 246813, "abc"],
      ["2026-11-06", "despesa", 7000, "def"],
      ["2026-11-01", "receita", 410000, "ghi"],
    ]);
  });
  it("CSV do cartão Nubank (date,title,amount): positivo é compra; pagamento da fatura não é receita", () => {
    const r = lerCsv("date,title,amount\n2026-11-10,Padaria,12.50\n2026-11-05,Pagamento recebido,-500.00\n2026-11-06,Estorno Loja,-20.00");
    expect(r.contaSugerida).toBe("cartao_credito");
    expect(r.linhas.map((l) => [l.kind, l.tipo, l.amountCents, l.incluir])).toEqual([
      ["despesa", "compra", 1250, true],
      ["transferencia", "pagamento_fatura", 50000, false],
      ["receita", "estorno", 2000, true],
    ]);
  });
  it("CSV do cartão Nubank: parcelas viram parcelamento e limite convertido não é gasto", () => {
    const r = lerCsv(
      [
        "date,title,amount",
        "2026-10-29,Loja Exemplo Relojoaria - Parcela 6/10,179.80",
        "2026-11-09,Perfumaria Exemplo - Parcela 1/3,123.97",
        "2026-10-29,Pix no Crédito - Fulana Exemplo - 2/2,42.28",
        "2026-11-07,Limite convertido em saldo na sua conta do Nubank,103.74",
        "2026-11-09,IOF de compra internacional,4.00",
      ].join("\n"),
    );
    const [antiga, nova, pix, limite, iof] = r.linhas;
    expect(antiga).toMatchObject({ tipo: "parcela", date: null, dataNaFatura: "2026-10-29", description: "Loja Exemplo Relojoaria", parcela: { atual: 6, total: 10 } });
    expect(nova).toMatchObject({ tipo: "parcela", date: "2026-11-09", parcela: { atual: 1, total: 3 } });
    expect(pix).toMatchObject({ tipo: "parcela", description: "Pix no Crédito - Fulana Exemplo", parcela: { atual: 2, total: 2 } });
    expect(limite).toMatchObject({ tipo: "operacao_credito", incluir: false });
    expect(iof).toMatchObject({ tipo: "tarifa", amountCents: 400 });
  });
  it("CSV do Bradesco: título antes do cabeçalho, colunas Crédito e Débito, linhas de saldo ignoradas", () => {
    const csv = [
      "Extrato de: Agência: 0000 | Conta: 00000-0",
      "",
      "Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)",
      "31/10/2026;SALDO ANTERIOR;;;;1.000,00",
      "03/11/2026;PIX QR CODE DINAMICO;123;;45,90;954,10",
      "05/11/2026;TRANSFERENCIA PIX;456;200,00;;1.154,10",
      "06/11/26;Pagto Cartao Credito;789;;300,00;854,10",
      "Total;;;200,00;345,90;",
    ].join("\n");
    const r = lerCsv(decodificar(new Uint8Array(Buffer.from(csv, "latin1"))));
    expect(r.linhas.map((l) => [l.date, l.kind, l.amountCents, l.externalId])).toEqual([
      ["2026-11-03", "despesa", 4590, "123"],
      ["2026-11-05", "receita", 20000, "456"],
      ["2026-11-06", "transferencia", 30000, "789"],
    ]);
  });
  it("CSV com ponto e vírgula, valor brasileiro e Latin-1", () => {
    const bytes = new Uint8Array([...Buffer.from("Data;Histórico;Valor\n03/11/2026;Padaria São José;-1.234,56\n", "latin1")]);
    const r = lerCsv(decodificar(bytes));
    expect(r.linhas[0]).toMatchObject({ date: "2026-11-03", description: "Padaria São José", amountCents: 123456, kind: "despesa" });
  });
});
