"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { sair } from "@/app/entrar/actions";
import { Mascote } from "./Mascote";
import { Icone, MENU } from "./nav";

/** Menu lateral fixo, só no computador (lg+). */
export function Sidebar({ nome }: { nome: string | null }) {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 border-r border-line bg-surface/40 px-3 py-6 lg:flex">
      <Link href="/inicio" className="flex items-center gap-2.5 px-2">
        <Mascote estado="trabalhando" tamanho={44} />
        <span className="flex flex-col leading-tight">
          <span className="text-[15px] font-extrabold tracking-tight">Reserva de Marcha</span>
          <span className="font-pixel text-[10px] text-accent">v{process.env.NEXT_PUBLIC_APP_VERSION}</span>
        </span>
      </Link>
      <nav aria-label="Navegação principal">
        <ul className="flex flex-col gap-0.5">
          {MENU.map((i) => {
            const ativo = path.startsWith(i.href);
            return (
              <li key={i.href}>
                <Link
                  href={i.href}
                  aria-current={ativo ? "page" : undefined}
                  className={`flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-bold ${ativo ? "bg-accent-soft text-accent-strong" : "text-muted hover:bg-surface-2 hover:text-ink"}`}
                >
                  <Icone nome={i.icone} size={19} />
                  {i.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="mt-auto flex flex-col gap-1 px-1">
        {nome && <span className="px-2 text-xs text-muted">Conectado como {nome}</span>}
        <form action={sair}>
          <button className="btn btn-ghost w-full justify-start">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            Sair
          </button>
        </form>
      </div>
    </aside>
  );
}
