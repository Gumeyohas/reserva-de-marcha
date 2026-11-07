// Gera uma prancha com o mascote em vários horários e climas (uso interno de desenvolvimento).
import { writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Mascote } from "../src/components/Mascote";
import { condicaoDoCodigo, type Clima } from "../src/lib/weather";

const base = (code: number): Clima => ({ ...condicaoDoCodigo(code), temperatura: 25, maxima: 29, minima: 21, nascerSol: 308, porSol: 1097, local: "Rio" });
const casos: [string, number, Clima | null, "trabalhando" | "pensando" | "comemorando"][] = [
  ["07:30 limpo", 450, base(0), "trabalhando"],
  ["12:00 parcial", 720, base(2), "trabalhando"],
  ["16:00 chuva", 960, base(63), "trabalhando"],
  ["18:15 entardecer", 1095, base(1), "pensando"],
  ["05:10 amanhecer", 310, base(0), "trabalhando"],
  ["01:14 noite limpa", 74, base(0), "trabalhando"],
  ["22:00 tempestade", 1320, base(95), "comemorando"],
  ["09:00 neblina", 540, base(45), "trabalhando"],
  ["14:00 sem API", 840, null, "trabalhando"],
];
const cards = casos
  .map(([t, min, c, e]) => `<figure style="margin:0;background:#0E1A22;padding:8px;border-radius:12px;color:#B9C0CA;font:12px sans-serif">${renderToStaticMarkup(<Mascote estado={e} tamanho={240} clima={c} minutos={min} />)}<figcaption>${t}</figcaption></figure>`)
  .join("");
writeFileSync(process.argv[2]!, `<!doctype html><body style="margin:0;background:#F7F5F0"><div style="display:grid;grid-template-columns:repeat(3,256px);gap:10px;padding:10px">${cards}</div></body>`);
