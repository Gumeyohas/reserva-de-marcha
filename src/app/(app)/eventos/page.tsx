import type { Metadata } from "next";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { Abrir, Alerta, brl, Campo, dataCurta, mesCurto, Numero, OpcoesConta, Secao } from "@/components/plano";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { listAccounts } from "@/server/accounts";
import { listEvents } from "@/server/planning";
import { projetar } from "@/server/projection";
import { criarPrevisto, excluirPrevisto, statusPrevisto, valorPrevisto } from "../planejamento/actions";
import { criarEvento, excluirEvento } from "./actions";

export const metadata: Metadata = { title: "Eventos" };

const SIMULAR = [100000, 200000, 300000, 500000];
const STATUS = { previsto: "Previsto", confirmado: "Confirmado", realizado: "Pago", cancelado: "Cancelado" } as const;

export default async function EventosPage({ searchParams }: { searchParams: Promise<{ sim?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const hoje = todayISO();
  // ?sim=<id do item>:<centavos>  (simula um valor para um item que ainda não tem)
  const [simId, simValor] = (sp.sim ?? "").split(":");
  const simulacoes = simId && Number(simValor) > 0 ? { [simId]: Number(simValor) } : undefined;
  const [eventos, contas, base, comSim] = await Promise.all([
    listEvents(db, user.id),
    listAccounts(db, user.id),
    projetar(db, user.id, { hoje, meses: 12 }),
    simulacoes ? projetar(db, user.id, { hoje, meses: 12, simulacoes }) : Promise.resolve(null),
  ]);
  const usaveis = contas.filter((a) => !a.archived && (a.type === "cartao_credito" || accountGroup(a.type) === "livre"));

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Eventos</h1>
          <p className="text-sm text-muted">Viagens, festas, aniversários: tudo do evento num lugar só, com quem paga o quê.</p>
        </div>
        <Link href="/planejamento" className="btn">
          Planejamento
        </Link>
      </header>

      {comSim && (
        <Alerta>
          <strong>Simulação:</strong> com {brl(Number(simValor))} nesse item, o mês mais apertado fica em {comSim.maisApertado ? `${brl(comSim.maisApertado.sobraCents)} (${mesCurto(comSim.maisApertado.mes)})` : "—"}, o menor saldo em {brl(comSim.menorSaldo.valorCents)} e o uso da reserva em {brl(comSim.usoReservaCents)}
          {comSim.usoReservaCents > base.usoReservaCents ? ` (+${brl(comSim.usoReservaCents - base.usoReservaCents)})` : ""}.
          <Link href="/eventos" scroll={false} className="ml-auto font-bold">
            Limpar
          </Link>
        </Alerta>
      )}

      {eventos.length === 0 && <p className="card p-5 text-sm text-muted">Nenhum evento ainda. Crie um para juntar os gastos de uma viagem ou festa.</p>}

      {eventos.map((e) => {
        const pct = e.budgetCents ? Math.min(100, Math.round((e.previstoCents / e.budgetCents) * 100)) : null;
        return (
          <Secao
            key={e.id}
            titulo={e.name}
            acao={
              <span className="hint">
                {dataCurta(e.startDate)}
                {e.endDate && e.endDate !== e.startDate ? ` a ${dataCurta(e.endDate)}` : ""}
              </span>
            }
          >
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Numero rotulo="Você vai gastar" valor={brl(e.previstoCents)} detalhe={e.desconhecidos ? `+ ${e.desconhecidos} sem valor` : undefined} tom={e.budgetCents && e.previstoCents > e.budgetCents ? "alerta" : undefined} />
              <Numero rotulo="Confirmado" valor={brl(e.confirmadoCents)} />
              <Numero rotulo="Já pago" valor={brl(e.pagoCents)} tom="bom" />
              <Numero rotulo="Outras pessoas pagam" valor={brl(e.outrosCents)} detalhe="fora do seu orçamento" />
            </div>
            {pct !== null && (
              <div className="flex flex-col gap-1">
                <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className="bar-in h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 100 ? "var(--warn)" : "var(--accent)" }} />
                </div>
                <span className="hint">
                  {pct}% do orçamento de {brl(e.budgetCents!)}
                </span>
              </div>
            )}
            <ul className="flex flex-col">
              {e.itens.map((x) => (
                <li key={x.id} className={`flex flex-col gap-2 border-t border-line py-3 ${x.status === "cancelado" ? "opacity-50" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block font-bold">{x.description}</span>
                      <span className="hint">
                        {dataCurta(x.date)} · {STATUS[x.status]}
                        {x.paidBy ? ` · paga: ${x.paidBy}` : x.accountName ? ` · ${x.accountName}` : ""}
                        {x.installments > 1 ? ` · ${x.installments}x` : ""}
                      </span>
                    </span>
                    <span className="font-extrabold">{x.amountCents === null ? "Valor a definir" : brl(x.amountCents)}</span>
                  </div>
                  {x.amountCents === null && !x.paidBy && x.status !== "cancelado" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="hint">E se custar</span>
                      {SIMULAR.map((v) => (
                        <Link key={v} href={`/eventos?sim=${x.id}:${v}`} scroll={false} aria-current={simId === x.id && Number(simValor) === v} className="chip min-h-9 px-3">
                          {brl(v).replace(",00", "")}
                        </Link>
                      ))}
                      <FormAcao action={valorPrevisto} botao="Definir" primario={false}>
                        <input type="hidden" name="id" value={x.id} />
                        <input name="valor" inputMode="decimal" aria-label="Valor" className="input w-28" placeholder="Valor" />
                      </FormAcao>
                    </div>
                  )}
                  {x.status !== "realizado" && x.status !== "cancelado" && (
                    <div className="flex flex-wrap gap-2">
                      {x.status === "previsto" && (
                        <FormAcao action={statusPrevisto} botao="Confirmar" primario={false}>
                          <input type="hidden" name="id" value={x.id} />
                          <input type="hidden" name="status" value="confirmado" />
                        </FormAcao>
                      )}
                      <FormAcao action={statusPrevisto} botao="Pago" primario={false}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="status" value="realizado" />
                      </FormAcao>
                      <FormAcao action={statusPrevisto} botao="Cancelar" primario={false}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="status" value="cancelado" />
                      </FormAcao>
                      <FormAcao action={excluirPrevisto} botao="Excluir" primario={false}>
                        <input type="hidden" name="id" value={x.id} />
                      </FormAcao>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-start gap-3">
              <Abrir rotulo="Adicionar item" primario>
                <FormAcao action={criarPrevisto} botao="Adicionar">
                  <input type="hidden" name="eventId" value={e.id} />
                  <input type="hidden" name="kind" value="despesa" />
                  <Campo rotulo="Item" className="w-full">
                    <input name="description" required maxLength={120} className="input" placeholder="Ex.: Hospedagem" />
                  </Campo>
                  <Campo rotulo="Valor" className="w-32">
                    <input name="valor" inputMode="decimal" className="input" placeholder="vazio = não sei" />
                  </Campo>
                  <Campo rotulo="Data" className="w-40">
                    <input type="date" name="date" required defaultValue={e.startDate} className="input" />
                  </Campo>
                  <Campo rotulo="Como pagar" className="min-w-40 flex-1">
                    <select name="accountId" className="input">
                      <OpcoesConta contas={usaveis} />
                    </select>
                  </Campo>
                  <Campo rotulo="Parcelas" className="w-24">
                    <input name="parcelas" type="number" min={1} max={48} defaultValue={1} className="input" />
                  </Campo>
                  <Campo rotulo="Quem paga (se não for você)" className="min-w-40 flex-1">
                    <input name="paidBy" maxLength={60} className="input" placeholder="vazio = você" />
                  </Campo>
                </FormAcao>
              </Abrir>
              <details>
                <summary className="btn btn-ghost cursor-pointer list-none [&::-webkit-details-marker]:hidden">Excluir evento</summary>
                <div className="pop mt-2 flex flex-col gap-2">
                  <span className="hint">Apaga o evento e todos os itens dele.</span>
                  <FormAcao action={excluirEvento} botao="Excluir de vez" primario={false}>
                    <input type="hidden" name="id" value={e.id} />
                  </FormAcao>
                </div>
              </details>
            </div>
          </Secao>
        );
      })}

      <Secao titulo="Novo evento">
        <FormAcao action={criarEvento} botao="Criar evento">
          <Campo rotulo="Nome" className="min-w-48 flex-[2]">
            <input name="name" required maxLength={80} className="input" placeholder="Ex.: Viagem de fim de ano" />
          </Campo>
          <Campo rotulo="Começa" className="w-40">
            <input type="date" name="inicio" required defaultValue={hoje} className="input" />
          </Campo>
          <Campo rotulo="Termina" className="w-40">
            <input type="date" name="fim" className="input" />
          </Campo>
          <Campo rotulo="Orçamento" className="w-32">
            <input name="orcamento" inputMode="decimal" className="input" placeholder="opcional" />
          </Campo>
        </FormAcao>
      </Secao>
    </>
  );
}
