"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BARRA, Icone } from "./nav";

/** Barra de navegação de baixo, só no celular e tablet. */
export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Navegação principal" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-lg justify-around">
        {BARRA.map((i) => {
          const ativo = path.startsWith(i.href) || (i.ativoEm ?? []).some((p) => path.startsWith(p));
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={ativo ? "page" : undefined}
                className={`flex min-h-14 min-w-14 flex-col items-center justify-center gap-1 text-[11px] ${ativo ? "font-bold text-accent" : "font-semibold text-muted"}`}
              >
                <Icone nome={i.icone} size={22} />
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
