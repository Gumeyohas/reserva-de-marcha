import type { Metadata } from "next";
import Link from "next/link";
import { Icone, MENU } from "@/components/nav";
import { requireUser } from "@/lib/auth";
import { sair } from "../../entrar/actions";

export const metadata: Metadata = { title: "Mais" };

/** Celular: o resto do menu que não cabe na barra de baixo. */
export default async function MaisPage() {
  const user = await requireUser();
  const itens = MENU.filter((i) => !["/inicio", "/movimentacoes", "/orcamento", "/beneficios"].includes(i.href));
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <h1 className="text-2xl font-extrabold tracking-tight">Mais</h1>
      <nav aria-label="Outras telas" className="card overflow-hidden">
        <ul>
          {itens.map((i) => (
            <li key={i.href} className="border-t border-line first:border-t-0">
              <Link href={i.href} className="flex min-h-14 items-center gap-3 px-4 font-bold hover:bg-surface-2">
                <span className="text-muted">
                  <Icone nome={i.icone} />
                </span>
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <form action={sair} className="card flex items-center justify-between gap-3 p-4">
        <span className="text-sm text-muted">{user.name ? `Conectado como ${user.name}` : "Conectado"}</span>
        <button className="btn">Sair</button>
      </form>
      <p className="text-center font-pixel text-[10px] text-muted">Reserva de Marcha v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
    </div>
  );
}
