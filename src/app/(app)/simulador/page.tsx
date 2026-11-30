import type { Metadata } from "next";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { Alerta, brl, Campo, dataCurta, lerCenario, mesCurto, OpcoesCategoria, OpcoesConta, reais, Secao, SeletorCenario } from "@/components/plano";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { parseBRL } from "@/lib/money";
import { listAccounts } from "@/server/accounts";
import { listCategoryTree } from "@/server/categories";
import { DomainError } from "@/server/errors";
import { simular, type Prioridade } from "@/server/simulator";
import { comprarDeVerdade } from "./actions";

export const metadata: Metadata = { title: "Simulador" };

const PRIORIDADES: { v: Prioridade; l: string }[] = [
  { v: "necessaria", l: "Necessária" },
  { v: "planejada", l: "Planejada" },
  { v: "desejo", l: "Desejo" },
];

type SP = { descricao?: string; valor?: string; data?: string; conta?: string; juros?: string; prioridade?: string; parcelas?: string; cenario?: string; categoria?: string };

export default async function SimuladorPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const hoje = todayISO();
  const cenario = lerCenario(sp.cenario);
  const [contas, arvore] = await Promise.all([listAccounts(db, user.id), listCategoryTree(db, user.id)]);
  const usaveis = contas.filter((a) => !a.archived && (a.type === "cartao_credito" || accountGroup(a.type) === "livre"));
  const prioridade: Prioridade = PRIORIDADES.some((p) => p.v === sp.prioridade) ? (sp.prioridade as Prioridade) : "planejada";
  const valorCents = sp.valor ? parseBRL(sp.valor) : null;
  const parcelasPedidas = (sp.parcelas ?? "1,2,3,6,10")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 24);
  const juros = Number((sp.juros ?? "0").replace(",", "."));

  let resultado: Awaited<ReturnType<typeof simular>> | null = null;
  let erro: string | null = null;
  if (sp.descricao || sp.valor) {
    try {
      resultado = await simular(
        db,
        user.id,
        { descricao: sp.descricao ?? "", valorCents: valorCents ?? 0, data: /^\d{4}-\d{2}-\d{2}$/.test(sp.data ?? "") ? sp.data! : hoje, accountId: sp.conta ?? "", jurosMensalPct: Number.isFinite(juros) ? juros : 0, prioridade },
        parcelasPedidas.length ? parcelasPedidas : [1],
        { cenario, hoje },
      );
    } catch (e) {
      erro = e instanceof DomainError ? e.message : "Não foi possível simular. Confira os campos.";
      if (!(e instanceof DomainError)) console.error(e);
    }
  }
  const rec = resultado?.recomendacao;
  const melhor = resultado?.opcoes.find((o) => o.parcelas === rec?.parcelas);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Simulador</h1>
          <p className="text-sm text-muted">Veja o efeito de uma compra antes de fazer. Nada é gravado até você confirmar.</p>
        </div>
        <SeletorCenario atual={cenario} base="/simulador" params={{ ...sp, cenario: undefined }} />
      </header>

      <Secao titulo="A compra">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="cenario" value={cenario} />
          <Campo rotulo="O que é" className="min-w-48 flex-[2]">
            <input name="descricao" required maxLength={120} defaultValue={sp.descricao} className="input" placeholder="Ex.: Fone novo" />
          </Campo>
          <Campo rotulo="Valor à vista" className="w-32">
            <input name="valor" required inputMode="decimal" defaultValue={sp.valor} className="input" />
          </Campo>
          <Campo rotulo="Data" className="w-40">
            <input type="date" name="data" defaultValue={sp.data ?? hoje} className="input" />
          </Campo>
          <Campo rotulo="Como pagar" className="min-w-40 flex-1">
            <select name="conta" defaultValue={sp.conta} className="input">
              <OpcoesConta contas={usaveis} />
            </select>
          </Campo>
          <Campo rotulo="Juros ao mês (%)" className="w-32">
            <input name="juros" inputMode="decimal" defaultValue={sp.juros ?? "0"} className="input" />
          </Campo>
          <Campo rotulo="Parcelas a comparar" className="w-40">
            <input name="parcelas" defaultValue={sp.parcelas ?? "1,2,3,6,10"} className="input" />
          </Campo>
          <Campo rotulo="Prioridade" className="w-36">
            <select name="prioridade" defaultValue={prioridade} className="input">
              {PRIORIDADES.map((p) => (
                <option key={p.v} value={p.v}>
                  {p.l}
                </option>
              ))}
            </select>
          </Campo>
          <button className="btn btn-primary">Simular</button>
        </form>
        <p className="hint">Juros só valem para compras parceladas. Em conta, a simulação é sempre à vista.</p>
      </Secao>

      {erro && <Alerta>{erro}</Alerta>}

      {resultado && rec && (
        <>
          <section
            aria-label="Recomendação"
            className={`rise flex flex-col gap-2 rounded-3xl p-5 lg:p-7 ${rec.tipo === "comprar" ? "bg-hero text-hero-text" : "bg-warn-soft text-warn-text"}`}
          >
            <span className={`text-sm ${rec.tipo === "comprar" ? "text-hero-muted" : ""}`}>{rec.tipo === "comprar" ? "Recomendação" : rec.tipo === "adiar" ? "Melhor adiar" : "Não cabe agora"}</span>
            <span className="text-2xl font-extrabold tracking-tight lg:text-3xl">{rec.texto}</span>
            {melhor && rec.tipo === "comprar" && (
              <span className="text-sm font-semibold text-mint">
                {melhor.parcelas > 1 ? `${melhor.parcelas}x de ${brl(melhor.parcelaCents)}` : brl(melhor.parcelaCents)}
                {melhor.primeiraFatura && ` · primeira na fatura de ${dataCurta(melhor.primeiraFatura)}`}
                {` · menor saldo ${brl(melhor.menorSaldo.valorCents)} em ${dataCurta(melhor.menorSaldo.data)}`}
              </span>
            )}
          </section>

          <Secao titulo="Comparação">
            <div className="-mx-5 overflow-x-auto px-5">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-semibold">Forma</th>
                    <th className="py-2 pr-3 text-right font-semibold">Parcela</th>
                    <th className="py-2 pr-3 text-right font-semibold">Juros</th>
                    <th className="py-2 pr-3 font-semibold">Faturas</th>
                    <th className="py-2 pr-3 text-right font-semibold">Usa da reserva</th>
                    <th className="py-2 pr-3 text-right font-semibold">Menor saldo</th>
                    <th className="py-2 pr-3 text-right font-semibold">Limite depois</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {resultado.opcoes.map((o) => (
                    <tr key={o.parcelas} className={`border-t border-line ${o.parcelas === rec.parcelas ? "bg-accent-soft/50" : ""}`}>
                      <td className="py-3 pr-3 font-bold">{o.parcelas === 1 ? "À vista" : `${o.parcelas}x`}</td>
                      <td className="py-3 pr-3 text-right">{brl(o.parcelaCents)}</td>
                      <td className="py-3 pr-3 text-right">{o.jurosCents ? brl(o.jurosCents) : "—"}</td>
                      <td className="py-3 pr-3">{o.primeiraFatura ? `${dataCurta(o.primeiraFatura)}${o.parcelas > 1 && o.ultimaFatura ? ` a ${mesCurto(o.ultimaFatura.slice(0, 7))}` : ""}` : "Débito na conta"}</td>
                      <td className={`py-3 pr-3 text-right ${o.usoReservaExtraCents ? "font-bold text-warn-text" : ""}`}>{o.usoReservaExtraCents ? brl(o.usoReservaExtraCents) : "Nada"}</td>
                      <td className={`py-3 pr-3 text-right ${o.menorSaldo.valorCents < 0 ? "font-bold text-warn-text" : ""}`}>{brl(o.menorSaldo.valorCents)}</td>
                      <td className={`py-3 pr-3 text-right ${!o.cabeNoLimite ? "font-bold text-warn-text" : ""}`}>{o.limiteDepoisCents === null ? "—" : brl(o.limiteDepoisCents)}</td>
                      <td className="py-2 text-right">
                        <FormAcao action={comprarDeVerdade} botao="Registrar" primario={o.parcelas === rec.parcelas && rec.tipo === "comprar"} rotuloBotao={`Registrar compra ${o.parcelas === 1 ? "à vista" : `em ${o.parcelas}x`}`}>
                          <input type="hidden" name="accountId" value={sp.conta} />
                          <input type="hidden" name="descricao" value={sp.descricao} />
                          <input type="hidden" name="data" value={sp.data ?? hoje} />
                          <input type="hidden" name="parcelas" value={o.parcelas} />
                          <input type="hidden" name="parcela" value={reais(o.parcelaCents)} />
                          <input type="hidden" name="valor" value={reais(valorCents)} />
                          <input type="hidden" name="categoryId" value={sp.categoria ?? ""} />
                        </FormAcao>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form method="get" className="flex flex-wrap items-end gap-2">
              {Object.entries(sp)
                .filter(([k]) => k !== "categoria")
                .map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v} />
                ))}
              <Campo rotulo="Categoria ao registrar" className="min-w-48">
                <select name="categoria" defaultValue={sp.categoria ?? ""} className="input">
                  <OpcoesCategoria arvore={arvore} />
                </select>
              </Campo>
              <button className="btn">Usar esta categoria</button>
            </form>
            <p className="hint">
              &quot;Registrar&quot; grava a compra de verdade (parcelada no cartão ou lançamento na conta). O limite fica preso pelo total da compra, não só pela parcela.
            </p>
          </Secao>

          {melhor && (
            <Secao titulo={`Sobra por mês com ${melhor.parcelas === 1 ? "à vista" : `${melhor.parcelas}x`}`}>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-4">
                {melhor.porMes.map((m) => (
                  <li key={m.mes} className="flex justify-between gap-2 border-b border-line py-1.5">
                    <span className="font-semibold">{mesCurto(m.mes)}</span>
                    <span>
                      <span className={m.comCents < 0 ? "font-bold text-warn-text" : "font-bold"}>{brl(m.comCents)}</span>
                      {m.comCents !== m.semCents && <span className="hint block text-right">era {brl(m.semCents)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <Link href="/planejamento" className="text-sm font-bold text-accent">
                Ver o planejamento completo
              </Link>
            </Secao>
          )}
        </>
      )}
    </>
  );
}
