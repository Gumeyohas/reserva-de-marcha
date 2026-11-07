import { useId } from "react";
import { descreverJanela, faseDoCeu, type Clima } from "@/lib/weather";
import { Janela } from "./Janela";

export type EstadoMascote = "trabalhando" | "pensando" | "comemorando";

const LABEL: Record<EstadoMascote, string> = {
  trabalhando: "Mascote trabalhando no computador",
  pensando: "Mascote pensando",
  comemorando: "Mascote comemorando uma meta atingida",
};

/** Cenário fixo: cadeira, mesa, monitor e caneca. Grade de 48×44 pixels (janela no alto). */
function Cenario() {
  return (
    <>
      <path fill="#3A434E" d="M4 10h1v15h-1zM4 26h14v1h-14zM10 27h2v5h-2zM6 32h10v1h-10z" />
      <path fill="#5A6470" d="M5 10h2v15h-2zM26 20h1v1h-1zM28 20h1v1h-1zM23 21h7v1h-7zM4 25h14v1h-14z" />
      <path fill="#0E1A22" d="M9 24h14v1h-14zM6 33h1v1h-1zM10 33h1v1h-1zM15 33h1v1h-1zM19 33h6v2h-6z" />
      <path fill="#1A2A33" d="M28 8h15v1h-15zM28 9h1v10h-1zM42 9h1v10h-1zM28 19h15v1h-15zM34 20h3v1h-3zM32 21h7v1h-7zM9 22h14v2h-14zM20 25h3v8h-3z" />
      <path fill="#F7A445" d="M43 18h3v1h-3zM23 22h24v1h-24z" />
      <path fill="#BE540E" d="M23 23h24v1h-24z" />
      <path fill="#903609" d="M23 24h24v1h-24zM24 25h2v8h-2zM43 25h2v10h-2zM25 33h1v2h-1z" />
      <path fill="#042F3A" d="M29 9h13v10h-13z" />
      <path fill="#F0780F" d="M43 19h4v2h-4zM43 21h3v1h-3z" />
    </>
  );
}

function Corpo() {
  return (
    <>
      <path fill="#064D55" d="M9 13h2v10h-2z" />
      <path fill="#0B6F6F" d="M11 13h1v1h-1zM15 13h2v1h-2zM11 14h6v1h-6zM11 15h3v3h-3zM15 15h2v3h-2zM11 18h6v5h-6z" />
      <path fill="#3ECCB9" d="M12 13h3v1h-3zM14 15h1v3h-1z" />
      <path fill="#F2C6A0" d="M12 12h2v1h-2z" />
    </>
  );
}

function Cabeca({ sorrindo = false }: { sorrindo?: boolean }) {
  return (
    <>
      <path fill="#4A2E1E" d="M11 2h7v1h-7zM10 3h9v1h-9zM9 4h6v1h-6zM9 5h10v1h-10zM9 6h4v2h-4zM9 8h2v2h-2zM9 10h4v1h-4zM10 11h3v1h-3z" />
      <path fill="#6E4529" d="M15 4h4v1h-4z" />
      <path fill="#D99E78" d="M11 8h2v2h-2zM13 11h1v1h-1zM14 12h4v1h-4z" />
      <path fill="#F2C6A0" d={`M13 6h6v1h-6zM19 7h1v1h-1zM13 8h2v2h-2zM16 9h2v1h-2zM19 9h1v1h-1zM13 10h6v1h-6z${sorrindo ? "M14 11h3v1h-3z" : "M14 11h5v1h-5z"}`} />
      <path fill="#0E1A22" d="M13 7h6v1h-6zM15 8h1v2h-1zM19 8h1v1h-1zM18 9h1v1h-1z" />
      <path fill="#CBEBE3" d="M16 8h3v1h-3z" />
      <g className="px-blink">
        <path fill="#0E1A22" d="M17 8h1v1h-1z" />
      </g>
      <path fill={sorrindo ? "#903609" : "#D99E78"} d="M17 11h2v1h-2z" />
    </>
  );
}

const CODIGO = (
  <>
    <path fill="#3ECCB9" d="M30 10h6v1h-6zM30 16h8v1h-8zM30 22h10v1h-10zM30 26h7v1h-7zM30 32h5v1h-5zM30 34h6v1h-6zM30 40h8v1h-8zM30 46h10v1h-10zM30 50h7v1h-7zM30 56h5v1h-5z" />
    <path fill="#CBEBE3" d="M30 12h9v1h-9zM32 18h7v1h-7zM32 24h6v1h-6zM30 30h9v1h-9zM30 36h9v1h-9zM32 42h7v1h-7zM32 48h6v1h-6zM30 54h9v1h-9z" />
    <path fill="#F7A445" d="M32 14h5v1h-5zM30 20h4v1h-4zM32 28h4v1h-4zM32 38h5v1h-5zM30 44h4v1h-4zM32 52h4v1h-4z" />
  </>
);

/**
 * Mascote pixel art do app. SVG puro, sem imagens; animação para com "reduzir movimento".
 * Use só em momentos com significado: trabalho em andamento, resposta sendo montada, meta batida.
 */
function minutosSaoPaulo(): number {
  const [h, m] = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" })
    .format(new Date())
    .split(":")
    .map(Number);
  return h! * 60 + m!;
}

export function Mascote({
  estado = "trabalhando",
  tamanho = 144,
  clima = null,
  minutos: minutosFixos,
}: {
  estado?: EstadoMascote;
  tamanho?: number;
  /** Tempo atual para a janela. Sem ele, a janela mostra só a hora do dia. */
  clima?: Clima | null;
  /** Só para prévias e testes: fixa o horário (minutos desde a meia-noite). */
  minutos?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const clip = `tela-${uid}`;
  const minutos = minutosFixos ?? minutosSaoPaulo();
  const fase = faseDoCeu(minutos, clima?.nascerSol, clima?.porSol);
  return (
    <svg
      viewBox="0 -8 48 44"
      width={tamanho}
      height={(tamanho * 44) / 48}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`${LABEL[estado]}; pela janela: ${descreverJanela(fase, clima)}`}
    >
      <defs>
        <clipPath id={clip}>
          <rect x="29" y="9" width="13" height="10" />
        </clipPath>
      </defs>
      <Janela clima={clima} minutosServidor={minutos} clipId={`janela-${uid}`} />
      <Cenario />

      {estado === "trabalhando" && (
        <>
          <g className="px-steam">
            <path fill="#CBEBE3" d="M44 14h1v1h-1zM43 15h1v1h-1zM44 16h1v1h-1z" />
          </g>
          <g className="px-steam px-late">
            <path fill="#CBEBE3" d="M45 12h1v1h-1zM44 13h1v1h-1zM45 15h1v1h-1z" />
          </g>
          <g clipPath={`url(#${clip})`}>
            <g className="px-code">{CODIGO}</g>
          </g>
          <g className="px-cursor">
            <path fill="#F7A445" d="M30 17h2v1h-2z" />
          </g>
          <Corpo />
          <g className="px-bob">
            <Cabeca />
          </g>
          <path fill="#0B6F6F" d="M13 15h3v4h-3zM13 19h9v1h-9z" />
          <path fill="#064D55" d="M13 20h9v1h-9z" />
          <g className="px-type">
            <path fill="#F2C6A0" d="M22 19h2v1h-2zM22 20h3v1h-3z" />
            <path fill="#D99E78" d="M24 19h1v1h-1z" />
          </g>
          <g className="px-type px-type-late">
            <path fill="#F2C6A0" d="M23 20h2v1h-2zM23 21h3v1h-3z" />
            <path fill="#D99E78" d="M25 20h1v1h-1z" />
          </g>
        </>
      )}

      {estado === "pensando" && (
        <>
          <path fill="#3ECCB9" d="M30 11h3v1h-3zM30 13h5v1h-5z" />
          <path fill="#F7A445" d="M34 11h4v1h-4z" />
          <path fill="#CBEBE3" d="M30 15h7v1h-7z" />
          <g className="px-cursor">
            <path fill="#F7A445" d="M30 17h2v1h-2z" />
          </g>
          <path fill="#FFFFFF" d="M22 1h7v4h-7z" />
          <path fill="#0E1A22" d="M22 0h7v1h-7zM22 5h7v1h-7zM21 1h1v4h-1zM29 1h1v4h-1zM21 6h1v1h-1zM20 7h1v1h-1z" />
          <g className="px-dot"><path fill="#0B6F6F" d="M23 2h1v2h-1z" /></g>
          <g className="px-dot px-d2"><path fill="#0B6F6F" d="M25 2h1v2h-1z" /></g>
          <g className="px-dot px-d3"><path fill="#0B6F6F" d="M27 2h1v2h-1z" /></g>
          <Corpo />
          <Cabeca />
          <path fill="#0B6F6F" d="M13 15h3v4h-3zM14 13h2v2h-2z" />
          <path fill="#064D55" d="M16 12h2v4h-2z" />
          <path fill="#F2C6A0" d="M17 11h2v1h-2zM18 12h1v1h-1z" />
        </>
      )}

      {estado === "comemorando" && (
        <>
          <path fill="#3ECCB9" d="M32 13h1v1h-1zM33 14h1v1h-1zM34 15h1v1h-1zM35 14h1v1h-1zM36 13h1v1h-1zM37 12h1v1h-1zM38 11h1v1h-1z" />
          <Corpo />
          <g className="px-bob-fast">
            <Cabeca sorrindo />
          </g>
          <path fill="#0B6F6F" d="M17 13h4v2h-4zM21 3h1v12h-1zM8 3h1v11h-1z" />
          <path fill="#064D55" d="M22 3h1v12h-1zM7 3h1v11h-1z" />
          <path fill="#F2C6A0" d="M21 1h2v2h-2zM7 1h2v2h-2z" />
          <g className="px-conf"><path fill="#F7A445" d="M8 0h1v1h-1zM26 2h1v1h-1z" /></g>
          <g className="px-conf px-c2"><path fill="#3ECCB9" d="M4 1h1v1h-1zM23 0h1v1h-1zM40 1h1v1h-1z" /></g>
          <g className="px-conf px-c3"><path fill="#F0780F" d="M12 0h1v1h-1zM33 1h1v1h-1zM46 0h1v1h-1z" /></g>
          <g className="px-conf px-c4"><path fill="#0B6F6F" d="M1 2h1v1h-1zM29 0h1v1h-1zM44 2h1v1h-1z" /></g>
        </>
      )}
    </svg>
  );
}
