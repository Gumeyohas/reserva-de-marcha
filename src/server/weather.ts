import "server-only";
import { parseOpenMeteo, type Clima } from "@/lib/weather";

// Rio de Janeiro. Pode virar configuração em Ajustes no futuro.
const LOCAL = { nome: "Rio de Janeiro", lat: -22.9068, lon: -43.1729 };

const URL_API =
  "https://api.open-meteo.com/v1/forecast" +
  `?latitude=${LOCAL.lat}&longitude=${LOCAL.lon}` +
  "&current=temperature_2m,weather_code,is_day,cloud_cover" +
  "&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min" +
  "&timezone=America%2FSao_Paulo&forecast_days=1";

/**
 * Clima atual pela Open-Meteo (gratuita, sem chave). Fica em cache por 20 minutos.
 * Se a API falhar, retorna null e o mascote mostra só a hora, sem inventar o tempo.
 */
export async function getClima(): Promise<Clima | null> {
  try {
    const res = await fetch(URL_API, { next: { revalidate: 1200 }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    return parseOpenMeteo(await res.json(), LOCAL.nome);
  } catch {
    return null;
  }
}
