import { describe, expect, it } from "vitest";
import { condicaoDoCodigo, faseDoCeu, parseOpenMeteo, progressoAstro } from "@/lib/weather";

const exemplo = {
  current: { time: "2026-11-07T14:00", interval: 900, temperature_2m: 27.6, weather_code: 2, is_day: 1, cloud_cover: 55 },
  daily: {
    time: ["2026-11-07"],
    sunrise: ["2026-11-07T05:08"],
    sunset: ["2026-11-07T18:17"],
    temperature_2m_max: [29.4],
    temperature_2m_min: [21.2],
  },
};

describe("clima", () => {
  it("lê a resposta da Open-Meteo", () => {
    expect(parseOpenMeteo(exemplo, "Rio de Janeiro")).toEqual({
      condicao: "parcial",
      descricao: "Parcialmente nublado",
      temperatura: 28,
      maxima: 29,
      minima: 21,
      nascerSol: 308,
      porSol: 1097,
      local: "Rio de Janeiro",
    });
  });

  it("formato inesperado vira null, sem inventar", () => {
    expect(parseOpenMeteo({ erro: true }, "Rio")).toBeNull();
    expect(parseOpenMeteo({ ...exemplo, daily: { ...exemplo.daily, sunrise: [] } }, "Rio")).toBeNull();
  });

  it("códigos WMO", () => {
    expect(condicaoDoCodigo(0).condicao).toBe("limpo");
    expect(condicaoDoCodigo(3).condicao).toBe("nublado");
    expect(condicaoDoCodigo(45).condicao).toBe("neblina");
    expect(condicaoDoCodigo(53).condicao).toBe("garoa");
    expect(condicaoDoCodigo(63).condicao).toBe("chuva");
    expect(condicaoDoCodigo(81).descricao).toBe("Pancadas de chuva");
    expect(condicaoDoCodigo(95).condicao).toBe("tempestade");
  });

  it("fase do céu pelo horário", () => {
    expect(faseDoCeu(5 * 60, 308, 1097)).toBe("amanhecer");
    expect(faseDoCeu(12 * 60, 308, 1097)).toBe("dia");
    expect(faseDoCeu(18 * 60 + 20, 308, 1097)).toBe("entardecer");
    expect(faseDoCeu(1 * 60 + 14, 308, 1097)).toBe("noite");
    expect(faseDoCeu(23 * 60)).toBe("noite");
  });

  it("sol anda da esquerda para a direita durante o dia", () => {
    expect(progressoAstro(330)).toBe(0);
    expect(progressoAstro(720)).toBeCloseTo(0.5);
    expect(progressoAstro(1110)).toBe(1);
    expect(progressoAstro(0)).toBeCloseTo((1440 - 1110) / (1440 - 1110 + 330));
  });
});
