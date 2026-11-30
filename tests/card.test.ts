import { describe, expect, it } from "vitest";
import { cronograma, dataFechamento, dataVencimento, dividirParcelas, faturaDaCompra, periodoDaFatura, restanteCents, situacaoFatura, faturaQueVenceEm, mesDeVencimento, vencimentoUtil } from "@/lib/card";

describe("ciclo do cartão", () => {
  it("compra antes do fechamento fica na fatura do mês; no dia ou depois, vai para a próxima", () => {
    expect(faturaDaCompra("2026-11-27", 28)).toBe("2026-11");
    expect(faturaDaCompra("2026-11-28", 28)).toBe("2026-12");
    expect(faturaDaCompra("2026-12-30", 28)).toBe("2027-01");
  });
  it("vencimento no mês seguinte quando o dia é menor que o fechamento", () => {
    expect(dataVencimento("2026-11", 28, 5)).toBe("2026-12-05");
    expect(dataVencimento("2026-11", 3, 10)).toBe("2026-11-10");
  });
  it("dia 31 em fevereiro vira o último dia", () => {
    expect(dataFechamento("2027-02", 31)).toBe("2027-02-28");
    expect(periodoDaFatura("2027-03", 31)).toEqual({ inicio: "2027-02-28", fim: "2027-03-31" });
  });
});

describe("parcelas", () => {
  it("sobra de centavos vai para a 1ª parcela", () => {
    expect(dividirParcelas(100000, 3)).toEqual([33334, 33333, 33333]);
    expect(dividirParcelas(400400 * 3, 3)).toEqual([400400, 400400, 400400]);
  });
  it("parcelas pagas antes do app ficam de fora do cronograma e da dívida", () => {
    const p = { totalCents: 187450 * 10, parcelas: 10, primeiraFatura: "2026-08", pagasAntes: 3 };
    const c = cronograma(p);
    expect(c[0]).toEqual({ numero: 4, fatura: "2026-11", valorCents: 187450 });
    expect(c.at(-1)!.fatura).toBe("2027-05");
    expect(restanteCents(p)).toBe(187450 * 7);
  });
  it("situação da fatura", () => {
    const base = { fechamentoAnterior: "2026-10-28", fechamento: "2026-11-28", vencimento: "2026-12-05", totalCents: 1000 };
    expect(situacaoFatura({ ...base, hoje: "2026-11-08", pagoCents: 0 })).toBe("aberta");
    expect(situacaoFatura({ ...base, hoje: "2026-12-01", pagoCents: 0 })).toBe("fechada");
    // 05/12/2026 é sábado: dá para pagar até segunda, 07/12, sem atraso
    expect(situacaoFatura({ ...base, hoje: "2026-12-06", pagoCents: 0 })).toBe("fechada");
    expect(situacaoFatura({ ...base, hoje: "2026-12-08", pagoCents: 0 })).toBe("vencida");
    expect(situacaoFatura({ ...base, hoje: "2026-12-02", pagoCents: 400 })).toBe("parcial");
    expect(vencimentoUtil("2026-12-05")).toBe("2026-12-07");
    expect(vencimentoUtil("2026-12-25")).toBe("2026-12-28");
    expect(mesDeVencimento("2026-11", 28, 5)).toBe("2026-12");
    expect(mesDeVencimento("2026-11", 5, 20)).toBe("2026-11");
    expect(faturaQueVenceEm("2026-12", 28, 5)).toBe("2026-11");
    expect(situacaoFatura({ ...base, hoje: "2026-12-06", pagoCents: 1000 })).toBe("paga");
    expect(situacaoFatura({ ...base, hoje: "2026-10-01", pagoCents: 0 })).toBe("futura");
  });
});
