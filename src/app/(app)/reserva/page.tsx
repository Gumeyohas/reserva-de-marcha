import type { Metadata } from "next";
import { FormAcao } from "@/components/FormAcao";
import { Abrir, brl, Campo, dataCurta, mesCurto, Numero, OpcoesConta, Secao } from "@/components/plano";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { listAccounts } from "@/server/accounts";
import { cronogramaDe, faturaAberta, listCards, listPlans } from "@/server/cards";
import { projetar } from "@/server/projection";
import { bucketBalances, listSales, reserveHistory } from "@/server/reserve";
import { cancelarVenda, criarReserva, criarVenda, moverReserva, receberVenda } from "./actions";

export const metadata: Metadata = { title: "Reserva" };

export default async function ReservaPage() {
  const user = await requireUser();
  const hoje = todayISO();
  const [reservas, historico, vendas, contas, cartoes, planos, p] = await Promise.all([
    bucketBalances(db, user.id),
    reserveHistory(db, user.id),
    listSales(db, user.id),
    listAccounts(db, user.id),
    listCards(db, user.id),
    listPlans(db, user.id),
    projetar(db, user.id, { hoje, meses: 12 }),
  ]);
  const livres = contas.filter((a) => !a.archived && accountGroup(a.type) === "livre");
  const total = reservas.reduce((s, b) => s + b.saldoCents, 0);
  const metaTotal = reservas.reduce((s, b) => s + (b.targetCents ?? 0), 0);
  const recompor = Math.max(0, metaTotal - total);
  const cardPorId = new Map(cartoes.map((c) => [c.id, c]));
  const restantes = (planId: string | null) => {
    const plano = planos.find((x) => x.id === planId);
    const card = plano && cardPorId.get(plano.accountId);
    if (!plano || !card) return null;
    const aberta = faturaAberta(card, hoje);
    const r = cronogramaDe(plano).filter((x) => x.fatura >= aberta);
    return { n: r.length, cents: r.reduce((s, x) => s + x.valorCents, 0), descricao: plano.description };
  };

  return (
    <>
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Reserva</h1>
        <p className="text-sm text-muted">Dinheiro que fica nas suas contas, mas não entra no que você pode gastar.</p>
      </header>

      <section aria-label="Reserva protegida" className="rise flex flex-col gap-4 rounded-3xl bg-hero p-5 text-hero-text lg:p-7">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-hero-muted">Reserva protegida</span>
          <span className="text-4xl font-extrabold tracking-tight lg:text-5xl">{brl(total)}</span>
          <span className="text-sm font-semibold text-mint">
            {p.autonomiaMeses !== null ? `Cobre ${p.autonomiaMeses.toFixed(1).replace(".", ",")} meses do seu custo médio (${brl(p.custoMedioCents)})` : "Cadastre compromissos para calcular a autonomia"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-white/10 pt-4 text-sm lg:grid-cols-3">
          <span>
            <span className="block text-hero-muted">Em conta hoje</span>
            <strong>{brl(p.livreHojeCents)}</strong>
          </span>
          <span>
            <span className="block text-hero-muted">Livre de verdade</span>
            <strong className={p.disponivelHojeCents < 0 ? "text-warn" : ""}>{brl(p.disponivelHojeCents)}</strong>
          </span>
          <span>
            <span className="block text-hero-muted">Para recompor a meta</span>
            <strong>{metaTotal ? brl(recompor) : "Sem meta"}</strong>
          </span>
        </div>
      </section>

      {p.tocaReserva && (
        <p className="pop rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn-text">
          <strong>Pela projeção, em {dataCurta(p.tocaReserva.data)} o saldo em conta fica abaixo da reserva</strong> ({brl(p.tocaReserva.valorCents)}). Se usar, registre o motivo aqui.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Secao titulo="Suas reservas">
          {reservas.length === 0 ? (
            <p className="text-sm text-muted">Crie a reserva de emergência e guarde nela o valor que já está separado nas contas.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {reservas.map((b) => {
                const pct = b.targetCents ? Math.min(100, Math.round((b.saldoCents / b.targetCents) * 100)) : null;
                return (
                  <li key={b.id} className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">
                        {b.name}
                        <span className="hint ml-2">{b.kind === "emergencia" ? "Emergência" : "Planejada"}</span>
                      </span>
                      <span className="text-lg font-extrabold">{brl(b.saldoCents)}</span>
                    </div>
                    {pct !== null && (
                      <>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <div className="bar-in h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="hint">
                          {pct}% da meta de {brl(b.targetCents!)}
                        </span>
                      </>
                    )}
                    <Abrir rotulo="Guardar ou usar">
                      <FormAcao action={moverReserva} botao="Registrar">
                        <input type="hidden" name="bucketId" value={b.id} />
                        <Campo rotulo="Movimento" className="w-32">
                          <select name="sentido" className="input">
                            <option value="guardar">Guardar</option>
                            <option value="usar">Usar</option>
                          </select>
                        </Campo>
                        <Campo rotulo="Valor" className="w-32">
                          <input name="valor" inputMode="decimal" required className="input" />
                        </Campo>
                        <Campo rotulo="Data" className="w-40">
                          <input type="date" name="date" defaultValue={hoje} className="input" />
                        </Campo>
                        <Campo rotulo="Motivo" className="w-full">
                          <input name="reason" required maxLength={120} className="input" placeholder="Ex.: conserto do carro" />
                        </Campo>
                      </FormAcao>
                    </Abrir>
                  </li>
                );
              })}
            </ul>
          )}
          <Abrir rotulo="Nova reserva" primario={reservas.length === 0}>
            <FormAcao action={criarReserva} botao="Criar">
              <Campo rotulo="Nome" className="min-w-40 flex-1">
                <input name="name" required maxLength={60} className="input" defaultValue={reservas.length ? "" : "Emergência"} />
              </Campo>
              <Campo rotulo="Tipo" className="w-36">
                <select name="kind" className="input">
                  <option value="emergencia">Emergência</option>
                  <option value="planejada">Planejada</option>
                </select>
              </Campo>
              <Campo rotulo="Meta" className="w-32">
                <input name="meta" inputMode="decimal" className="input" placeholder="opcional" />
              </Campo>
            </FormAcao>
          </Abrir>
          <p className="hint">A reserva é uma marcação: o dinheiro continua na conta, mas sai do &quot;livre&quot; e do que a verba pode usar.</p>
        </Secao>

        <Secao titulo="Histórico">
          {historico.length === 0 ? (
            <p className="text-sm text-muted">Nenhum movimento ainda.</p>
          ) : (
            <ul className="flex flex-col">
              {historico.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5 text-sm first:border-t-0">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{m.reason}</span>
                    <span className="hint">
                      {dataCurta(m.date)} · {m.bucket}
                    </span>
                  </span>
                  <span className={`shrink-0 font-extrabold ${m.amountCents < 0 ? "text-warn-text" : "text-accent"}`}>
                    {m.amountCents > 0 ? "+" : ""}
                    {brl(m.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Secao>
      </div>

      <Secao titulo="Venda de bens">
        {vendas.length === 0 && <p className="text-sm text-muted">Vendeu algo que ainda está pagando? Registre aqui: o dinheiro entra como receita extraordinária (fora da renda do mês) e pode ir direto para a reserva.</p>}
        <ul className="flex flex-col">
          {vendas.map((v) => {
            const r = restantes(v.planId);
            const ganho = v.originalCents !== null ? v.saleCents - v.originalCents : null;
            return (
              <li key={v.id} className={`flex flex-col gap-2 border-t border-line py-3 first:border-t-0 ${v.status === "cancelada" ? "opacity-50" : ""}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-bold">{v.description}</span>
                    <span className="hint">
                      {v.status === "recebida" ? `Recebida em ${dataCurta(v.receivedDate!)}` : v.status === "cancelada" ? "Cancelada" : v.expectedDate ? `A receber em ${dataCurta(v.expectedDate)}` : "A receber"}
                      {v.bucketId ? ` · vai para ${reservas.find((b) => b.id === v.bucketId)?.name ?? "a reserva"}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-extrabold">{brl(v.saleCents)}</span>
                    {ganho !== null && <span className={`hint ${ganho < 0 ? "text-warn-text" : ""}`}>{ganho < 0 ? `perda de ${brl(-ganho)}` : `ganho de ${brl(ganho)}`}</span>}
                  </span>
                </div>
                {r && r.n > 0 && (
                  <p className="hint">
                    A compra original ({r.descricao}) ainda tem {r.n} parcela{r.n > 1 ? "s" : ""} ({brl(r.cents)}) no cartão: elas continuam na projeção.
                  </p>
                )}
                {v.status === "a_receber" && (
                  <div className="flex flex-wrap gap-2">
                    <FormAcao action={receberVenda} botao="Recebi">
                      <input type="hidden" name="id" value={v.id} />
                      <Campo rotulo="Caiu em" className="min-w-36">
                        <select name="accountId" className="input">
                          <OpcoesConta contas={livres} />
                        </select>
                      </Campo>
                      <Campo rotulo="Data" className="w-40">
                        <input type="date" name="date" defaultValue={hoje} className="input" />
                      </Campo>
                      <Campo rotulo="Valor recebido" className="w-32">
                        <input name="valor" inputMode="decimal" className="input" placeholder={brl(v.saleCents).replace("R$", "").trim()} />
                      </Campo>
                    </FormAcao>
                    <FormAcao action={cancelarVenda} botao="Cancelar venda" primario={false}>
                      <input type="hidden" name="id" value={v.id} />
                    </FormAcao>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <Abrir rotulo="Registrar venda" primario={vendas.length === 0}>
          <FormAcao action={criarVenda} botao="Salvar venda">
            <Campo rotulo="O que vendeu" className="w-full">
              <input name="description" required maxLength={120} className="input" />
            </Campo>
            <Campo rotulo="Valor da venda" className="w-32">
              <input name="venda" inputMode="decimal" required className="input" />
            </Campo>
            <Campo rotulo="Quanto pagou" className="w-32">
              <input name="original" inputMode="decimal" className="input" placeholder="opcional" />
            </Campo>
            <Campo rotulo="Recebe em" className="w-40">
              <input type="date" name="previsto" className="input" />
            </Campo>
            <Campo rotulo="Compra parcelada ligada" className="min-w-48 flex-1">
              <select name="planId" className="input">
                <option value="">Nenhuma</option>
                {planos.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.description} ({x.installments}x, desde {mesCurto(x.firstStatement)})
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Guardar em" className="min-w-40 flex-1">
              <select name="bucketId" className="input">
                <option value="">Não guardar</option>
                {reservas.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Campo>
          </FormAcao>
        </Abrir>
      </Secao>
    </>
  );
}
