import { describe, expect, it } from "vitest";
import { formatBRL, parseBRL } from "@/lib/money";

describe("parseBRL", () => {
  it.each([
    ["1.234,56", 123456],
    ["R$ 1.234,56", 123456],
    ["2.468,13", 246813],
    ["50", 5000],
    ["50,5", 5050],
    ["0,99", 99],
    ["1234.56", 123456],
    ["-23,00", -2300],
    ["10.000", 1000000],
  ])("%s → %i centavos", (input, cents) => {
    expect(parseBRL(input)).toBe(cents);
  });

  it.each(["", "abc", "1,2,3", "1.23.4", "12,345", "R$"])("rejeita %j", (input) => {
    expect(parseBRL(input)).toBeNull();
  });
});

describe("formatBRL", () => {
  it("formata em reais", () => {
    expect(formatBRL(246813)).toBe("R$ 2.468,13");
    expect(formatBRL(0)).toBe("R$ 0,00");
  });
});
