import Link from "next/link";
import type { ReactNode } from "react";
import { CENARIOS, type Cenario } from "@/lib/planning";
import { formatShortDate } from "@/lib/dates";
import { nomeMes } from "@/lib/mes";
import { formatBRL } from "@/lib/money";
import type { AccountRow } from "@/server/accounts";
import type { CategoryNode } from "@/server/categories";

/** Valor para preencher um campo em reais (sem "R$"). */
export function reais(c: number | null | undefined) {
  return c ? formatBRL(c).replace("R$", "").replace(/ /g, "").trim() : "";
}

/** "dez/26" */
export function mesCurto(mes: string) {
  const n = nomeMes(mes);
  return `${n.slice(0, 3)}/${mes.slice(2, 4)}`;
}

export function dataCurta(iso: string) {
  return formatShortDate(iso);
}

const LISTA_CENARIOS = Object.keys(CENARIOS) as Cenario[];

export function lerCenario(v: string | undefined): Cenario {
  return (LISTA_CENARIOS as string[]).includes(v ?? "") ? (v as Cenario) : "provavel";
}

/** Chips de cenário que trocam o parâmetro da URL, mantendo os demais. */
export function SeletorCenario({ atual, base, params = {} }: { atual: Cenario; base: string; params?: Record<string, string | undefined> }) {
  return (
    <nav aria-label="Cenário" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
      {LISTA_CENARIOS.map((c) => {
        const todos: Record<string, string | undefined> = { ...params, cenario: c };
        const q = new URLSearchParams(Object.entries(todos).filter((e): e is [string, string] => !!e[1]));
        return (
          <Link key={c} href={`${base}?${q}`} aria-current={c === atual} className="chip shrink-0" title={CENARIOS[c].descricao} scroll={false}>
            {CENARIOS[c].label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Secao({ titulo, acao, children, className = "", id }: { titulo: string; acao?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} aria-label={titulo} className={`card flex flex-col gap-4 p-5 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-extrabold">{titulo}</h2>
        {acao}
      </div>
      {children}
    </section>
  );
}

/** Número com rótulo pequeno embaixo. */
export function Numero({ rotulo, valor, tom, detalhe }: { rotulo: string; valor: string; tom?: "bom" | "alerta"; detalhe?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="hint">{rotulo}</span>
      <span className={`text-xl font-extrabold tracking-tight lg:text-2xl ${tom === "alerta" ? "text-warn-text" : tom === "bom" ? "text-accent" : ""}`}>{valor}</span>
      {detalhe && <span className="hint">{detalhe}</span>}
    </div>
  );
}

export function Alerta({ children, href }: { children: ReactNode; href?: string }) {
  const cls = "pop flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn-text";
  return href ? (
    <Link href={href} className={cls}>
      {children}
    </Link>
  ) : (
    <p className={cls}>{children}</p>
  );
}

/** Abre um formulário curto dentro de um <details>, sem JavaScript. */
export function Abrir({ rotulo, children, primario = false }: { rotulo: string; children: ReactNode; primario?: boolean }) {
  return (
    <details className="group">
      <summary className={`btn ${primario ? "btn-primary" : ""} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{rotulo}</summary>
      <div className="pop mt-3 flex flex-col gap-3 rounded-2xl border border-line bg-surface-2/40 p-4">{children}</div>
    </details>
  );
}

export function Campo({ rotulo, children, className = "" }: { rotulo: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field min-w-0 ${className}`}>
      {rotulo}
      {children}
    </label>
  );
}

export function OpcoesConta({ contas, filtro }: { contas: AccountRow[]; filtro?: (a: AccountRow) => boolean }) {
  return (
    <>
      {contas
        .filter((a) => !a.archived && (!filtro || filtro(a)))
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
    </>
  );
}

export function OpcoesCategoria({ arvore, tipo = "despesa" }: { arvore: CategoryNode[]; tipo?: "despesa" | "receita" }) {
  return (
    <>
      <option value="">Sem categoria</option>
      {arvore
        .filter((c) => !c.archived && c.kind === tipo)
        .map((c) => (
          <optgroup key={c.id} label={c.name}>
            <option value={c.id}>{c.name}</option>
            {c.children
              .filter((f) => !f.archived)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </optgroup>
        ))}
    </>
  );
}

export const brl = formatBRL;
