"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { formatBRL } from "@/lib/money";
import type { LinhaRevisao, Revisao } from "@/server/imports";
import type { CategoriaOpcao, ContaOpcao } from "../movimentacoes/TransactionForm";
import { analisarArquivo, importar, type ResultadoImportacao } from "./actions";

const FORMATO: Record<Revisao["formato"], string> = {
  nubank_fatura: "Fatura do cartão Nubank",
  pluxee: "Extrato Pluxee (VR)",
  ofx: "Extrato OFX",
  csv: "Planilha CSV",
};

const ROTULO: Partial<Record<LinhaRevisao["tipo"], string>> = {
  parcela: "Parcela",
  estorno: "Estorno",
  tarifa: "Tarifa/IOF",
  pagamento_fatura: "Pagamento de fatura",
  credito_beneficio: "Crédito do benefício",
  operacao_credito: "Crédito com juros",
};

function dataCurta(d: string | null) {
  return d ? d.split("-").reverse().slice(0, 2).join("/") : "sem data";
}

const select = "h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm";

export function ImportFlow({ contas, categorias }: { contas: ContaOpcao[]; categorias: CategoriaOpcao[] }) {
  const [pending, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [rev, setRev] = useState<{ revisao: Revisao; fileName: string } | null>(null);
  const [linhas, setLinhas] = useState<LinhaRevisao[]>([]);
  const [ajustar, setAjustar] = useState(true);
  const [feito, setFeito] = useState<Extract<ResultadoImportacao, { ok: true }> | null>(null);
  const [filtro, setFiltro] = useState<"todas" | "marcadas" | "atencao">("todas");

  const marcadas = linhas.filter((l) => l.incluir);
  const total = marcadas.reduce((s, l) => s + (l.kind === "receita" ? -l.amountCents : l.amountCents), 0);
  const visiveis = useMemo(
    () => linhas.filter((l) => (filtro === "marcadas" ? l.incluir : filtro === "atencao" ? !!l.duplicada || !!l.nota || (!l.categoryId && l.kind !== "transferencia") : true)),
    [linhas, filtro],
  );

  function alterar(hash: string, patch: Partial<LinhaRevisao>) {
    setLinhas((ls) => ls.map((l) => (l.hash === hash ? { ...l, ...patch } : l)));
  }

  function analisar(form: FormData) {
    setErro(null);
    setFeito(null);
    start(async () => {
      const r = await analisarArquivo(form);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setRev({ revisao: r.revisao, fileName: r.fileName });
      setLinhas(r.revisao.linhas);
    });
  }

  function confirmar() {
    if (!rev) return;
    const r = rev.revisao;
    setErro(null);
    start(async () => {
      const res = await importar({
        accountId: r.accountId,
        formato: r.formato,
        fileName: rev.fileName,
        faturaMes: r.meta.faturaMes ?? null,
        periodo: r.meta.periodo ?? null,
        ignorados: linhas.length - marcadas.length,
        ajustarSaldoCents: ajustar && r.meta.saldoCents !== undefined ? r.meta.saldoCents : null,
        linhas: marcadas.map((l) => ({
          hash: l.hash,
          date: l.date,
          description: l.description,
          amountCents: l.amountCents,
          kind: l.kind,
          tipo: l.tipo,
          categoryId: l.kind === "transferencia" ? null : l.categoryId,
          contraparteId: l.kind === "transferencia" ? l.contraparteId : null,
          parcela: l.parcela,
          dataNaFatura: l.dataNaFatura,
        })),
      });
      if (!res.ok) setErro(res.erro);
      else {
        setFeito(res);
        setRev(null);
        setLinhas([]);
      }
    });
  }

  if (feito) {
    return (
      <section role="status" className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4 text-accent-strong">
        <strong className="text-lg">Importação concluída</strong>
        <span className="text-sm">
          {feito.importados} lançamento(s) importado(s){feito.parcelamentos ? `, sendo ${feito.parcelamentos} parcelamento(s)` : ""}.
          {feito.repetidos ? ` ${feito.repetidos} já existia(m) e foi(ram) ignorado(s).` : ""}
          {feito.ajusteSaldoCents ? ` Saldo inicial ajustado em ${formatBRL(feito.ajusteSaldoCents)} para bater com o extrato.` : ""}
        </span>
        <div className="flex gap-2">
          <Link href="/movimentacoes" className="flex h-11 items-center rounded-xl bg-accent px-4 text-sm font-bold text-white dark:text-ink">
            Ver movimentações
          </Link>
          <button onClick={() => setFeito(null)} className="h-11 rounded-xl border border-accent-strong/30 px-4 text-sm font-bold">
            Importar outro
          </button>
        </div>
      </section>
    );
  }

  if (!rev) {
    return (
      <form action={analisar} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          Arquivo
          <input
            name="arquivo"
            type="file"
            required
            accept=".pdf,.ofx,.csv,.txt,application/pdf,text/csv"
            className="rounded-xl border border-dashed border-line bg-surface p-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:font-bold"
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          Conta
          <select name="accountId" defaultValue="" className="h-11 rounded-xl border border-line bg-surface px-3 text-[15px]">
            <option value="">Detectar pelo arquivo (fatura Nubank, Pluxee)</option>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.institutionName}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted">
          Aceita: fatura do cartão Nubank (PDF), extrato Pluxee (PDF), extratos de banco em OFX ou CSV (Bradesco, Nubank conta, XP…). Nada é gravado antes
          da sua conferência.
        </p>
        {erro && (
          <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
            {erro}
          </p>
        )}
        <button disabled={pending} aria-busy={pending} className="h-12 rounded-xl bg-accent font-bold text-white disabled:opacity-60 dark:text-ink">
          {pending ? "Lendo o arquivo…" : "Ler arquivo"}
        </button>
      </form>
    );
  }

  const r = rev.revisao;
  const outrasContas = contas.filter((c) => c.id !== r.accountId);
  return (
    <div className="flex flex-col gap-3 pb-24">
      <section className="flex flex-col gap-2 rounded-2xl bg-hero p-4 text-hero-text">
        <span className="text-xs text-hero-muted">{FORMATO[r.formato]}</span>
        <strong className="text-lg">{r.accountName}</strong>
        <span className="text-xs text-hero-muted">
          {[r.meta.periodo && `Período ${r.meta.periodo}`, r.meta.vencimento && `vence ${dataCurta(r.meta.vencimento)}`, r.meta.totalCents !== undefined && `total ${formatBRL(r.meta.totalCents)}`]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="text-xs text-hero-muted">
          {linhas.length} lidos · {linhas.filter((l) => l.duplicada).length} já existem · {rev.fileName}
        </span>
      </section>

      {r.avisos.map((a) => (
        <p key={a} role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
          {a}
        </p>
      ))}

      {r.meta.saldoCents !== undefined && (
        <label className="flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
          <input type="checkbox" checked={ajustar} onChange={(e) => setAjustar(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" />
          <span>
            <strong className="block">Deixar o saldo igual ao do extrato ({formatBRL(r.meta.saldoCents)})</strong>
            <span className="text-muted">Saldo no app hoje: {formatBRL(r.saldoAtualCents)}. Ajusta o saldo inicial da conta depois de importar.</span>
          </span>
        </label>
      )}

      <div className="flex gap-2 overflow-x-auto">
        {(["todas", "marcadas", "atencao"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFiltro(f)}
            aria-pressed={filtro === f}
            className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-bold ${filtro === f ? "bg-ink text-ground" : "border border-line bg-surface"}`}
          >
            {f === "todas" ? `Todas · ${linhas.length}` : f === "marcadas" ? `Vão entrar · ${marcadas.length}` : "Precisam de atenção"}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-2">
        {visiveis.map((l) => (
          <li key={l.hash} className={`flex flex-col gap-2 rounded-2xl border p-3 ${l.incluir ? "border-line bg-surface" : "border-dashed border-line bg-surface-2/50"}`}>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={l.incluir}
                onChange={(e) => alterar(l.hash, { incluir: e.target.checked })}
                aria-label={`Importar ${l.description}`}
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-[15px] font-bold">{l.description}</span>
                <span className="flex flex-wrap gap-1 text-xs text-muted">
                  <span>{dataCurta(l.date)}</span>
                  {ROTULO[l.tipo] && <span className="rounded-full bg-surface-2 px-1.5 font-semibold">{ROTULO[l.tipo]}</span>}
                  {l.parcela && <span className="rounded-full bg-surface-2 px-1.5 font-semibold">{l.parcela.atual}/{l.parcela.total}</span>}
                </span>
              </span>
              <span className={`shrink-0 text-[15px] font-bold ${l.kind === "receita" ? "text-accent" : l.kind === "transferencia" ? "text-muted" : ""}`}>
                {l.kind === "receita" ? "+ " : l.kind === "despesa" ? "− " : ""}
                {formatBRL(l.parcela ? l.amountCents : l.amountCents)}
              </span>
            </label>
            {l.duplicada && <p className="rounded-lg bg-warn-soft px-2 py-1 text-xs font-semibold text-warn-text">{l.duplicada.detalhe}</p>}
            {l.nota && <p className="text-xs text-muted">{l.nota}</p>}
            {l.incluir &&
              (l.kind === "transferencia" ? (
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  {r.accountType === "cartao_credito" ? "Saiu de qual conta" : "Para qual conta/cartão"}
                  <select value={l.contraparteId ?? ""} onChange={(e) => alterar(l.hash, { contraparteId: e.target.value || null })} className={select}>
                    <option value="">Escolha</option>
                    {outrasContas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  <span>
                    Categoria
                    {l.origemCategoria && <span className="ml-1 font-normal text-accent">· {l.origemCategoria === "aprendido" ? "aprendida com você" : "sugerida"}</span>}
                  </span>
                  <select value={l.categoryId ?? ""} onChange={(e) => alterar(l.hash, { categoryId: e.target.value || null, origemCategoria: null })} className={select}>
                    <option value="">Sem categoria</option>
                    {categorias
                      .filter((c) => (l.kind === "receita" ? c.kind === "receita" : c.kind !== "receita"))
                      .map((c) =>
                        c.children.length ? (
                          <optgroup key={c.id} label={c.name}>
                            <option value={c.id}>{c.name} (geral)</option>
                            {c.children.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                          </optgroup>
                        ) : (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ),
                      )}
                  </select>
                </label>
              ))}
          </li>
        ))}
      </ul>

      {erro && (
        <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-text">
          {erro}
        </p>
      )}

      <div className="fixed inset-x-0 bottom-[76px] z-10 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-2">
          <button onClick={() => setRev(null)} className="h-12 rounded-xl border border-line px-4 text-sm font-bold">
            Cancelar
          </button>
          <button
            onClick={confirmar}
            disabled={pending || marcadas.length === 0}
            className="h-12 grow rounded-xl bg-accent text-sm font-bold text-white disabled:opacity-60 dark:text-ink"
          >
            {pending ? "Importando…" : `Importar ${marcadas.length} · ${formatBRL(total)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
