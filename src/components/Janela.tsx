"use client";

import { useSyncExternalStore } from "react";
import { faseDoCeu, progressoAstro, type Clima, type Fase } from "@/lib/weather";

/** Retângulo de pixels em notação de path SVG. */
const px = (x: number, y: number, w = 1, h = 1) => `M${x} ${y}h${w}v${h}h-${w}z`;

// Janela na parede, atrás do monitor. Vão interno: x 24–45, y −6–8.
const IN = { x: 24, y: -6, w: 22, h: 15 };

const CEU: Record<Fase, [string, string, string]> = {
  noite: ["#0B1430", "#132048", "#1B2C5C"],
  amanhecer: ["#3B3F7A", "#C46A7A", "#F7A445"],
  dia: ["#3E95D6", "#6CB5E8", "#A8D8F2"],
  entardecer: ["#3A2A5E", "#B4495A", "#F0780F"],
};
const CEU_FECHADO: Record<Fase, [string, string, string]> = {
  noite: ["#141B28", "#1C2433", "#252E3E"],
  amanhecer: ["#5A5E73", "#8A7F86", "#B49A8A"],
  dia: ["#7F8D9A", "#9AA6B1", "#B7C0C8"],
  entardecer: ["#4A4256", "#7D5E66", "#A77560"],
};
const NUVEM: Record<Fase, string> = { noite: "#3A4560", amanhecer: "#F2C6C0", dia: "#FFFFFF", entardecer: "#E9B7A7" };

const ESTRELAS: [number, number][] = [
  [26, -5], [30, -3], [33, -6], [38, -4], [43, -5], [44, -1], [27, 1], [40, 2], [31, 3],
];
const GOTAS: [number, number][] = [
  [25, -6], [28, -3], [31, -7], [33, -2], [36, -5], [39, -1], [41, -6], [44, -3], [26, 1], [37, 2], [43, 2], [30, 4],
];

function minutoAtual() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}
function assinar(cb: () => void) {
  const id = setInterval(cb, 30_000);
  return () => clearInterval(id);
}

function Nuvem({ x, y, grande, cor, atraso, duracao }: { x: number; y: number; grande?: boolean; cor: string; atraso: number; duracao: number }) {
  const d = grande ? px(x + 2, y, 3) + px(x + 1, y + 1, 6) + px(x, y + 2, 8) : px(x + 1, y, 2) + px(x, y + 1, 5);
  return (
    <g className="px-drift" style={{ animationDelay: `${atraso}s`, animationDuration: `${duracao}s` }}>
      <path fill={cor} d={d} />
    </g>
  );
}

/**
 * Janela do escritório do mascote. O céu segue a hora do aparelho (atualiza a cada 30 s)
 * e o tempo real (Open-Meteo): sol ou lua andando, nuvens, chuva, neblina e relâmpagos.
 */
export function Janela({ clima, minutosServidor, clipId }: { clima: Clima | null; minutosServidor: number; clipId: string }) {
  const minutos = useSyncExternalStore(assinar, minutoAtual, () => minutosServidor);
  const nascer = clima?.nascerSol ?? 330;
  const por = clima?.porSol ?? 1110;
  const fase = faseDoCeu(minutos, nascer, por);
  const cond = clima?.condicao ?? "limpo";
  const fechado = cond === "nublado" || cond === "chuva" || cond === "tempestade" || cond === "garoa" || cond === "neblina";
  const [c1, c2, c3] = (fechado ? CEU_FECHADO : CEU)[fase];

  const p = progressoAstro(minutos, nascer, por);
  const ax = Math.round(IN.x + 1 + p * (IN.w - 4));
  const ay = Math.round(2 - 6 * Math.sin(Math.PI * p));
  const ehDia = minutos >= nascer && minutos <= por;
  const corNuvem = fechado ? (fase === "noite" ? "#2E3646" : "#C9D1D8") : NUVEM[fase];

  return (
    <g aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <rect x={IN.x} y={IN.y} width={IN.w} height={IN.h} />
        </clipPath>
      </defs>
      {/* Moldura */}
      <path fill="#6E4529" d={px(23, -7, 24, 17)} />
      <g clipPath={`url(#${clipId})`}>
        {/* Céu em faixas, como gradiente de pixel art */}
        <path fill={c1} d={px(IN.x, -6, IN.w, 5)} />
        <path fill={c2} d={px(IN.x, -1, IN.w, 5)} />
        <path fill={c3} d={px(IN.x, 4, IN.w, 5)} />

        {/* Estrelas: só à noite e com céu aberto */}
        {fase === "noite" && !fechado &&
          ESTRELAS.map(([x, y], i) => (
            <g key={i} className="px-twinkle" style={{ animationDelay: `${(i * 0.7) % 3}s` }}>
              <path fill="#FDF1D8" d={px(x, y)} />
            </g>
          ))}

        {/* Sol ou lua, andando conforme a hora */}
        {!fechado || cond === "neblina" ? (
          ehDia ? (
            <g>
              <path fill="#FAD59E" d={px(ax - 1, ay, 5, 3) + px(ax, ay - 1, 3, 5)} opacity={0.55} />
              <path fill="#F7A445" d={px(ax, ay, 3, 3)} />
              <path fill="#FDF1D8" d={px(ax + 1, ay + 1)} />
            </g>
          ) : (
            <g>
              <path fill="#E6E2D8" d={px(ax, ay, 3, 3)} />
              <path fill={c1} d={px(ax + 2, ay, 1, 2)} />
            </g>
          )
        ) : null}

        {/* Nuvens passando */}
        {(cond === "parcial" || fechado) && (
          <>
            <Nuvem x={IN.x + 2} y={-5} grande cor={corNuvem} atraso={-4} duracao={36} />
            <Nuvem x={IN.x + 13} y={0} cor={corNuvem} atraso={-20} duracao={28} />
          </>
        )}
        {fechado && (
          <>
            <path fill={corNuvem} d={px(IN.x, -6, IN.w, 2) + px(IN.x + 3, -4, 6, 1) + px(IN.x + 13, -4, 7, 1)} />
            <Nuvem x={IN.x + 8} y={-3} grande cor={corNuvem} atraso={-12} duracao={44} />
          </>
        )}

        {/* Neblina */}
        {cond === "neblina" && (
          <g className="px-drift-slow">
            <path fill="#E6E2D8" opacity={0.45} d={px(IN.x - 4, 1, 30) + px(IN.x - 2, 4, 30) + px(IN.x - 6, 7, 30)} />
          </g>
        )}

        {/* Chuva e garoa */}
        {(cond === "chuva" || cond === "tempestade" || cond === "garoa") &&
          GOTAS.filter((_, i) => cond !== "garoa" || i % 2 === 0).map(([x, y], i) => (
            <g key={i} className={cond === "garoa" ? "px-rain-slow" : "px-rain"} style={{ animationDelay: `${-(i * 0.13).toFixed(2)}s` }}>
              <path fill="#94DBCD" d={px(x, y, 1, 2)} />
            </g>
          ))}

        {/* Relâmpago */}
        {cond === "tempestade" && (
          <g className="px-flash">
            <path fill="#FFFFFF" d={px(IN.x, IN.y, IN.w, IN.h)} />
          </g>
        )}
      </g>
      {/* Peitoril */}
      <path fill="#F7A445" d={px(22, 9, 26, 1)} />
    </g>
  );
}
