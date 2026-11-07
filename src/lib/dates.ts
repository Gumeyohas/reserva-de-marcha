/**
 * Datas no fuso de São Paulo, representadas como "AAAA-MM-DD" para evitar erros de fuso.
 */

export const TZ = "America/Sao_Paulo";

/** Data de hoje em São Paulo, no formato AAAA-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function toUTC(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function fromUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDays(iso: string, days: number): string {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}

/**
 * Feriados nacionais (fixos + Sexta-feira Santa) e feriados do estado do RJ (São Jorge).
 * Carnaval e Corpus Christi são pontos facultativos e não entram.
 */
export function holidays(year: number): Set<string> {
  const fixed = ["01-01", "04-21", "04-23", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  const set = new Set(fixed.map((md) => `${year}-${md}`));
  set.add(addDays(easterSunday(year), -2));
  return set;
}

export function isBusinessDay(iso: string): boolean {
  const dow = toUTC(iso).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !holidays(Number(iso.slice(0, 4))).has(iso);
}

/** Primeiro dia útil do mês (ano, mês 1–12). */
export function firstBusinessDay(year: number, month: number): string {
  let iso = `${year}-${String(month).padStart(2, "0")}-01`;
  while (!isBusinessDay(iso)) iso = addDays(iso, 1);
  return iso;
}

/**
 * Próxima data de salário (1º dia útil do mês). Se hoje é o dia do salário, é hoje.
 */
export function nextPayday(today: string = todayISO()): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const thisMonth = firstBusinessDay(y, m);
  if (today <= thisMonth) return thisMonth;
  return m === 12 ? firstBusinessDay(y + 1, 1) : firstBusinessDay(y, m + 1);
}

/** Ciclo salarial atual: do último salário (inclusive) até o próximo. */
export function payCycle(today: string = todayISO()): { start: string; end: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const thisMonth = firstBusinessDay(y, m);
  if (today >= thisMonth) {
    return { start: thisMonth, end: m === 12 ? firstBusinessDay(y + 1, 1) : firstBusinessDay(y, m + 1) };
  }
  return { start: m === 1 ? firstBusinessDay(y - 1, 12) : firstBusinessDay(y, m - 1), end: thisMonth };
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUTC(to).getTime() - toUTC(from).getTime()) / 86_400_000);
}

/** "sábado, 7 de novembro de 2026" */
export function formatFullDate(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(toUTC(iso));
}

/** "01/12" ou "seg, 01/12" */
export function formatShortDate(iso: string, withWeekday = false): string {
  const d = toUTC(iso);
  const base = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(d);
  if (!withWeekday) return base;
  const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(d).replace(".", "");
  return `${wd}, ${base}`;
}

export function greeting(now: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: TZ }).format(now));
  return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
