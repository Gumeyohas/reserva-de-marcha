"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Barra fina no topo que aparece no instante do clique num link interno
 * e some quando a tela nova chega. Dá retorno imediato mesmo se o servidor demorar.
 */
export function NavProgress() {
  const path = usePathname();
  const busca = useSearchParams();
  const aqui = `${path}?${busca.toString()}`;
  // Guarda em que tela o clique aconteceu; quando a tela muda, a barra some sozinha
  const [origem, setOrigem] = useState<string | null>(null);
  const ativo = origem !== null && origem === aqui;

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const marcar = () => {
      setOrigem(`${location.pathname}?${location.search.slice(1)}`);
      clearTimeout(t);
      t = setTimeout(() => setOrigem(null), 10000);
    };
    function aoClicar(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      marcar();
    }
    function aoEnviar(e: SubmitEvent) {
      const f = e.target as HTMLFormElement;
      if (f.method.toLowerCase() === "get") marcar();
    }
    document.addEventListener("click", aoClicar);
    document.addEventListener("submit", aoEnviar);
    return () => {
      document.removeEventListener("click", aoClicar);
      document.removeEventListener("submit", aoEnviar);
      clearTimeout(t);
    };
  }, []);

  if (!ativo) return null;
  return (
    <div className="nav-progress" role="progressbar" aria-label="Abrindo a tela">
      <i />
    </div>
  );
}
