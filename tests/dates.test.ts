import { describe, expect, it } from "vitest";
import {
  daysBetween,
  easterSunday,
  firstBusinessDay,
  formatFullDate,
  greeting,
  isBusinessDay,
  nextPayday,
  payCycle,
  todayISO,
} from "@/lib/dates";

describe("datas", () => {
  it("Páscoa", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });

  it("1º dia útil considera fim de semana e feriados", () => {
    expect(firstBusinessDay(2026, 12)).toBe("2026-12-01"); // terça
    expect(firstBusinessDay(2027, 1)).toBe("2027-01-04"); // 1/1 feriado (sex), 2-3 fim de semana
    expect(firstBusinessDay(2026, 11)).toBe("2026-11-03"); // 1 dom, 2 Finados
    expect(firstBusinessDay(2026, 8)).toBe("2026-08-03"); // 1 sáb
    expect(isBusinessDay("2026-04-03")).toBe(false); // Sexta-feira Santa
  });

  it("próximo salário", () => {
    expect(nextPayday("2026-11-07")).toBe("2026-12-01");
    expect(nextPayday("2026-12-01")).toBe("2026-12-01");
    expect(nextPayday("2026-12-02")).toBe("2027-01-04");
    expect(nextPayday("2026-11-02")).toBe("2026-11-03");
    expect(daysBetween("2026-11-07", "2026-12-01")).toBe(24);
  });

  it("ciclo salarial", () => {
    expect(payCycle("2026-11-07")).toEqual({ start: "2026-11-03", end: "2026-12-01" });
    expect(payCycle("2026-11-02")).toEqual({ start: "2026-10-01", end: "2026-11-03" });
    expect(payCycle("2027-01-02")).toEqual({ start: "2026-12-01", end: "2027-01-04" });
  });

  it("data por extenso no fuso de São Paulo", () => {
    expect(formatFullDate("2026-11-07")).toBe("sábado, 7 de novembro de 2026");
    // 02:00 UTC de 7/11 ainda é 6/11 em São Paulo
    expect(todayISO(new Date("2026-11-07T02:00:00Z"))).toBe("2026-11-06");
  });

  it("saudação pelo horário de São Paulo", () => {
    expect(greeting(new Date("2026-11-07T11:00:00Z"))).toBe("Bom dia"); // 08:00
    expect(greeting(new Date("2026-11-07T17:00:00Z"))).toBe("Boa tarde"); // 14:00
    expect(greeting(new Date("2026-11-07T04:14:00Z"))).toBe("Boa noite"); // 01:14
  });
});
