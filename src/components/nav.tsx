import type { ReactNode } from "react";

export interface ItemNav {
  href: string;
  label: string;
  curto?: string;
  icon: ReactNode;
}

const I = {
  inicio: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  mov: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  orcamento: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v9l6.4 6.4" />
    </>
  ),
  beneficios: (
    <>
      <rect x="3" y="8" width="18" height="13" rx="2" />
      <path d="M12 8v13M3 12h18M7.5 8a2.5 2.5 0 1 1 4.5-1.5V8M16.5 8A2.5 2.5 0 1 0 12 6.5" />
    </>
  ),
  contas: (
    <>
      <path d="M3 10 12 4l9 6" />
      <path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />
    </>
  ),
  cartoes: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      <path d="M2.5 10h19M6 15h4" />
    </>
  ),
  importar: <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  categorias: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  ajustes: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  planejamento: <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />,
  simulador: (
    <>
      <rect x="5" y="2.5" width="14" height="19" rx="2.5" />
      <path d="M8.5 6.5h7M9 11h.01M12 11h.01M15 11h.01M9 14.5h.01M12 14.5h.01M15 14.5h.01M9 18h.01M12 18h3" />
    </>
  ),
  eventos: (
    <>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4M8 14h3" />
    </>
  ),
  reserva: <path d="M12 3 4.5 6v5.5c0 4.7 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.8 7.5-9.5V6zM9 12l2 2 4-4" />,
  mais: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
};

export function Icone({ nome, size = 20 }: { nome: keyof typeof I; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {I[nome]}
    </svg>
  );
}

/** Menu completo (lateral no computador; tela "Mais" no celular). */
export const MENU: { href: string; label: string; icone: keyof typeof I }[] = [
  { href: "/inicio", label: "Início", icone: "inicio" },
  { href: "/movimentacoes", label: "Movimentações", icone: "mov" },
  { href: "/planejamento", label: "Planejamento", icone: "planejamento" },
  { href: "/simulador", label: "Simulador", icone: "simulador" },
  { href: "/orcamento", label: "Orçamento", icone: "orcamento" },
  { href: "/reserva", label: "Reserva", icone: "reserva" },
  { href: "/eventos", label: "Eventos", icone: "eventos" },
  { href: "/beneficios", label: "Benefícios", icone: "beneficios" },
  { href: "/contas", label: "Contas", icone: "contas" },
  { href: "/cartoes", label: "Cartões", icone: "cartoes" },
  { href: "/importar", label: "Importar extrato", icone: "importar" },
  { href: "/categorias", label: "Categorias", icone: "categorias" },
  { href: "/ajustes", label: "Ajustes", icone: "ajustes" },
];

/** Barra de baixo do celular: os quatro mais usados + Mais. */
export const BARRA: { href: string; label: string; icone: keyof typeof I; ativoEm?: string[] }[] = [
  { href: "/inicio", label: "Início", icone: "inicio" },
  { href: "/movimentacoes", label: "Movimentos", icone: "mov", ativoEm: ["/importar"] },
  { href: "/planejamento", label: "Planejar", icone: "planejamento", ativoEm: ["/simulador", "/eventos", "/reserva"] },
  { href: "/orcamento", label: "Orçamento", icone: "orcamento" },
  { href: "/mais", label: "Mais", icone: "mais", ativoEm: ["/beneficios", "/contas", "/cartoes", "/categorias", "/ajustes"] },
];
