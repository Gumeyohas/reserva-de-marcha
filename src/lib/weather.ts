import { z } from "zod";

/** Clima resumido para o mascote e a legenda. Dados: Open-Meteo (CC BY 4.0). */
export type Condicao = "limpo" | "parcial" | "nublado" | "neblina" | "garoa" | "chuva" | "tempestade";

export interface Clima {
  condicao: Condicao;
  descricao: string;
  temperatura: number;
  maxima: number | null;
  minima: number | null;
  /** Minutos desde a meia-noite (hora de São Paulo). */
  nascerSol: number;
  porSol: number;
  local: string;
}

/** Códigos WMO usados pela Open-Meteo. */
export function condicaoDoCodigo(code: number, nuvens: number | null = null): { condicao: Condicao; descricao: string } {
  if (code === 0) return nuvens !== null && nuvens > 40 ? { condicao: "parcial", descricao: "Poucas nuvens" } : { condicao: "limpo", descricao: "Céu limpo" };
  if (code === 1) return { condicao: "parcial", descricao: "Poucas nuvens" };
  if (code === 2) return { condicao: "parcial", descricao: "Parcialmente nublado" };
  if (code === 3) return { condicao: "nublado", descricao: "Nublado" };
  if (code === 45 || code === 48) return { condicao: "neblina", descricao: "Neblina" };
  if (code >= 51 && code <= 57) return { condicao: "garoa", descricao: "Garoa" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { condicao: "chuva", descricao: code >= 80 ? "Pancadas de chuva" : "Chuva" };
  if (code >= 95) return { condicao: "tempestade", descricao: "Tempestade" };
  if (code >= 71 && code <= 86) return { condicao: "nublado", descricao: "Nublado" };
  return { condicao: "parcial", descricao: "Parcialmente nublado" };
}

function minutosDe(isoLocal: string): number | null {
  const m = /T(\d{2}):(\d{2})/.exec(isoLocal);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const resposta = z.object({
  current: z.object({
    temperature_2m: z.number(),
    weather_code: z.number().int(),
    cloud_cover: z.number().nullable().optional(),
  }),
  daily: z.object({
    sunrise: z.array(z.string()).min(1),
    sunset: z.array(z.string()).min(1),
    temperature_2m_max: z.array(z.number().nullable()).optional(),
    temperature_2m_min: z.array(z.number().nullable()).optional(),
  }),
});

/** Converte a resposta da API. Retorna null se o formato não for o esperado (nunca inventa). */
export function parseOpenMeteo(json: unknown, local: string): Clima | null {
  const r = resposta.safeParse(json);
  if (!r.success) return null;
  const { current, daily } = r.data;
  const nascer = minutosDe(daily.sunrise[0]!);
  const por = minutosDe(daily.sunset[0]!);
  if (nascer === null || por === null) return null;
  const { condicao, descricao } = condicaoDoCodigo(current.weather_code, current.cloud_cover ?? null);
  return {
    condicao,
    descricao,
    temperatura: Math.round(current.temperature_2m),
    maxima: daily.temperature_2m_max?.[0] != null ? Math.round(daily.temperature_2m_max[0]) : null,
    minima: daily.temperature_2m_min?.[0] != null ? Math.round(daily.temperature_2m_min[0]) : null,
    nascerSol: nascer,
    porSol: por,
    local,
  };
}

export type Fase = "noite" | "amanhecer" | "dia" | "entardecer";

/** Fase do céu a partir do horário e do nascer/pôr do sol reais (padrão: 05:30 e 18:30). */
export function faseDoCeu(minutos: number, nascer = 330, por = 1110): Fase {
  const margem = 40;
  if (minutos >= nascer - margem && minutos < nascer + margem) return "amanhecer";
  if (minutos >= por - margem && minutos < por + margem) return "entardecer";
  if (minutos >= nascer + margem && minutos < por - margem) return "dia";
  return "noite";
}

/**
 * Posição do sol (dia) ou da lua (noite) ao longo da janela, de 0 (esquerda) a 1 (direita).
 */
export function progressoAstro(minutos: number, nascer = 330, por = 1110): number {
  if (minutos >= nascer && minutos <= por) return (minutos - nascer) / (por - nascer);
  const noite = 1440 - por + nascer;
  const decorrido = minutos > por ? minutos - por : minutos + 1440 - por;
  return Math.min(1, Math.max(0, decorrido / noite));
}

/** Texto acessível do que se vê pela janela. */
export function descreverJanela(fase: Fase, clima: Clima | null): string {
  const periodo = { noite: "noite", amanhecer: "amanhecer", dia: "dia", entardecer: "entardecer" }[fase];
  return clima ? `${periodo}, ${clima.descricao.toLowerCase()}` : periodo;
}
