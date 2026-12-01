import type { Metadata } from "next";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { Abrir, Alerta, brl, Campo, dataCurta, lerCenario, mesCurto, Numero, OpcoesCategoria, OpcoesConta, reais, Secao, SeletorCenario } from "@/components/plano";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { deslocarMes, nomeMes } from "@/lib/mes";
import { dataFechamento, dataVencimento, somarMeses, vencimentoUtil } from "@/lib/card";
import { gastoUnicoNoCiclo, sugerirGastoLivre } from "@/lib/planning";
import { parseBRL } from "@/lib/money";
import { listAccounts } from "@/server/accounts";
import { listCategoryTree } from "@/server/categories";
import { faturaAberta, listCards } from "@/server/cards";
import { listCommitments, listPlanned } from "@/server/planning";
import { projetar } from "@/server/projection";
import { criarCompromisso, criarPrevisto, encerrarCompromisso, excluirCompromisso, excluirPrevisto, salvarVerba, statusPrevisto } from "./actions";

export const metadata: Metadata = { title: "Planejamento" };

const CERTEZA = { certa: "Certa", provavel: "Provável", incerta: "Incerta" } as const;
const STATUS = { previsto: "Previsto", confirmado: "Confirmado", realizado: "Pago", cancelado: "Cancelado" } as const;

export default async function PlanejamentoPage({ searchParams }: { searchParams: Promise<{ cenario?: string; usarReserva?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const cenario = lerCenario(sp.cenario);
  const hoje = todayISO();
  const [p, semVerba, contas, arvore, compromissos, previstos, cardsInfo] = await Promise.all([
    projetar(db, user.id, { hoje, cenario, meses: 12 }),
    projetar(db, user.id, { hoje, cenario, meses: 12, semVerba: true }),
    listAccounts(db, user.id),
    listCategoryTree(db, user.id),
    listCommitments(db, user.id),
    listPlanned(db, user.id),
    listCards(db, user.id),
  ]);
  const cartoes = contas.filter((c) => c.type === "cartao_credito" && !c.archived);
  const cartaoVerba = cartoes.find((c) => c.id === p.verba.cartaoId);
  // Quanto da reserva você aceita usar (só para esta conta; não muda a reserva)
  const usarReserva = Math.min(semVerba.reservaHojeCents, Math.max(0, parseBRL(sp.usarReserva ?? "") ?? 0));
  const piso = semVerba.reservaHojeCents - usarReserva;
  const menor = semVerba.serie.reduce((m, x) => (x.saldoCents < m.saldoCents ? x : m), semVerba.serie[0]!);
  const usoMinimo = Math.max(0, semVerba.reservaHojeCents - menor.saldoCents);
  // Por cartão: a verba sai da conta nos vencimentos das faturas, da fatura aberta em diante
  const sugestoes = cardsInfo
    .filter((c) => cartoes.some((x) => x.id === c.id))
    .map((c) => {
      const aberta = faturaAberta(c, hoje);
      const vencimentos = Array.from({ length: 12 }, (_, i) => vencimentoUtil(dataVencimento(somarMeses(aberta, i), c.closingDay, c.dueDay)));
      return {
        id: c.id,
        nome: c.name,
        cents: sugerirGastoLivre(semVerba.serie, piso, vencimentos),
        unicoCents: gastoUnicoNoCiclo(semVerba.serie, piso, vencimentos[0]!),
        fecha: dataFechamento(aberta, c.closingDay),
        vence: vencimentos[0]!,
      };
    });
  const sugestao = sugestoes.find((x) => x.id === p.verba.cartaoId)?.cents ?? 0;
  const usoPct = p.verba.fixoCents ? Math.min(100, Math.round((p.verba.usadoCents / p.verba.fixoCents) * 100)) : 0;
  const soltos = previstos.filter((x) => !x.eventId && x.status !== "cancelado" && x.status !== "realizado");
  const ativos = compromissos.filter((c) => c.active && (!c.endMonth || c.endMonth >= hoje.slice(0, 7)));
  const encerrados = compromissos.filter((c) => !ativos.includes(c));
  const maiorMov = Math.max(1, ...p.meses.map((m) => Math.max(m.entradasCents, m.saidasCents)));
  const mesAtual = hoje.slice(0, 7);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Planejamento</h1>
          <p className="text-sm text-muted">Quanto sobra em cada mês, pelo mês em que cada conta vence.</p>
        </div>
        <SeletorCenario atual={cenario} base="/planejamento" />
      </header>

      {(p.faltaCaixa || p.tocaReserva) && (
        <div className="flex flex-col gap-2">
          {p.faltaCaixa && (
            <Alerta>
              <strong>Falta de caixa em {dataCurta(p.faltaCaixa.data)}:</strong> o saldo das contas fica em {brl(p.faltaCaixa.valorCents)}. Antecipe uma entrada ou adie uma compra.
            </Alerta>
          )}
          {p.tocaReserva && !p.faltaCaixa && (
            <Alerta href="/reserva">
              <strong>Em {dataCurta(p.tocaReserva.data)} o saldo encosta na reserva</strong> ({brl(p.tocaReserva.valorCents)} em conta para {brl(p.reservaHojeCents)} protegidos).
            </Alerta>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <section aria-label="Verba de gastos livres" className="rise flex flex-col gap-4 rounded-3xl bg-hero p-5 text-hero-text lg:col-span-3 lg:p-7">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-hero-muted">
              {p.verba.fixoCents ? `Ainda pode gastar no ${cartaoVerba?.name ?? "cartão"}${p.verba.fechaEm ? ` até a fatura fechar (${dataCurta(p.verba.fechaEm)})` : ""}` : "Verba de gastos livres no cartão"}
            </span>
            <span className="text-4xl font-extrabold tracking-tight lg:text-5xl">{p.verba.fixoCents ? brl(p.verba.restanteCents) : "Não definida"}</span>
            {p.verba.fixoCents > 0 && (
              <span className="text-sm font-semibold text-mint">
                {brl(p.verba.usadoCents)} usados de {brl(p.verba.fixoCents)} neste ciclo
              </span>
            )}
          </div>
          {p.verba.fixoCents > 0 && (
            <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Quanto da verba já foi usado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usoPct}>
              <div className="bar-in h-full rounded-full" style={{ width: `${usoPct}%`, background: usoPct >= 100 ? "var(--warn)" : "var(--mint)" }} />
            </div>
          )}
          <p className="text-xs text-hero-muted">
            Conta o que você compra no ciclo aberto, menos obrigatórios, assinaturas, compromissos cadastrados e parcelas de compras antigas. Nos meses seguintes, a verba inteira entra na fatura projetada.
          </p>
        </section>

        <Secao titulo="Quanto posso gastar" className="lg:col-span-2">
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="cenario" value={cenario} />
            <Campo rotulo="Aceito usar da reserva até" className="w-40">
              <input name="usarReserva" inputMode="decimal" defaultValue={reais(usarReserva)} placeholder="0,00" className="input" />
            </Campo>
            <button className="btn">Calcular</button>
          </form>
          {usoMinimo > 0 ? (
            <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn-text">
              Sem gastar mais nada, o saldo chega a {brl(menor.saldoCents)} em {dataCurta(menor.data)}: já usa {brl(usoMinimo)} da reserva de {brl(semVerba.reservaHojeCents)}.
              {usarReserva < usoMinimo ? ` Para sobrar algo, aceite usar mais que ${brl(usoMinimo)} ou cadastre as entradas que faltam.` : ""}
            </p>
          ) : (
            <p className="hint">Sem gastar mais nada, o saldo nunca fica abaixo da reserva. O menor saldo previsto é {brl(menor.saldoCents)} em {dataCurta(menor.data)}.</p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 pr-2 font-semibold">Cartão</th>
                <th className="py-1.5 pr-2 text-right font-semibold">Só neste ciclo</th>
                <th className="py-1.5 text-right font-semibold">Todo mês</th>
              </tr>
            </thead>
            <tbody>
              {sugestoes.map((x) => (
                <tr key={x.id} className="border-t border-line">
                  <td className="py-2 pr-2">
                    {x.nome}
                    <span className="hint block">
                      fecha {dataCurta(x.fecha)}, vence {dataCurta(x.vence)}
                    </span>
                  </td>
                  <td className="py-2 pr-2 text-right font-extrabold">{brl(x.unicoCents)}</td>
                  <td className="py-2 text-right font-extrabold">{brl(x.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            &quot;Só neste ciclo&quot;: quanto dá para gastar uma vez até a fatura fechar. &quot;Todo mês&quot;: verba fixa em cada fatura dos próximos 12 meses. Os dois mantêm o saldo em conta acima de {brl(piso)} (a reserva menos o que
            você aceita usar). Vale para um cartão de cada vez.
          </p>
          <span className="text-sm font-bold">Definir a verba fixa</span>
          <FormAcao action={salvarVerba} botao="Salvar verba">
            <Campo rotulo="Valor por fatura" className="w-32">
              <input name="valor" inputMode="decimal" defaultValue={reais(p.verba.fixoCents) || reais(sugestao)} className="input" />
            </Campo>
            <Campo rotulo="Cartão" className="min-w-40 flex-1">
              <select name="cardId" defaultValue={p.verba.cartaoId ?? cartoes[0]?.id ?? ""} className="input">
                <OpcoesConta contas={cartoes} />
              </select>
            </Campo>
          </FormAcao>
        </Secao>
      </div>

      <section aria-label="Resumo" className="rise card grid grid-cols-2 gap-4 p-5 lg:grid-cols-5">
        <Numero rotulo="Menor saldo em conta" valor={brl(p.menorSaldo.valorCents)} tom={p.menorSaldo.valorCents < 0 ? "alerta" : undefined} detalhe={`em ${dataCurta(p.menorSaldo.data)}`} />
        <Numero rotulo="Mês mais apertado" valor={p.maisApertado ? brl(p.maisApertado.sobraCents) : "—"} tom={p.maisApertado && p.maisApertado.sobraCents < 0 ? "alerta" : undefined} detalhe={p.maisApertado ? nomeMes(p.maisApertado.mes) : undefined} />
        <Numero rotulo="Reserva protegida" valor={brl(p.reservaHojeCents)} detalhe={p.autonomiaMeses !== null ? `${p.autonomiaMeses.toFixed(1).replace(".", ",")} meses de custo` : undefined} />
        <Numero rotulo="Última parcela" valor={p.ultimaParcela ? mesCurto(p.ultimaParcela) : "Nenhuma"} detalhe="fatura que vence nesse mês" />
        <Numero rotulo="Uso da reserva previsto" valor={brl(p.usoReservaCents)} tom={p.usoReservaCents > 0 ? "alerta" : "bom"} detalhe="soma dos meses negativos" />
      </section>

      <Secao titulo="Mês a mês" acao={<Link href="/simulador" className="text-sm font-bold text-accent">Simular uma compra</Link>}>
        <ol className="flex flex-col">
          {p.meses.map((m) => (
            <li key={m.mes} className="border-t border-line first:border-t-0">
              <details className="group">
                <summary className="grid cursor-pointer list-none grid-cols-[5.5rem_1fr_auto] items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
                  <span className="font-bold first-letter:uppercase">
                    {mesCurto(m.mes)}
                    {m.mes === mesAtual && <span className="hint block">este mês</span>}
                  </span>
                  <span className="flex flex-col gap-1" aria-hidden="true">
                    <span className="h-1.5 rounded-full bg-accent/70" style={{ width: `${Math.max(2, (m.entradasCents / maiorMov) * 100)}%` }} />
                    <span className="h-1.5 rounded-full bg-warn/70" style={{ width: `${Math.max(2, (m.saidasCents / maiorMov) * 100)}%` }} />
                  </span>
                  <span className="text-right">
                    <span className={`block font-extrabold ${m.sobraCents < 0 ? "text-warn-text" : ""}`}>{brl(m.sobraCents)}</span>
                    <span className="hint">
                      {m.desconhecidos.length > 0 && `${m.desconhecidos.length} sem valor · `}fim: {brl(m.dinheiroFimCents)}
                    </span>
                  </span>
                </summary>
                <div className="pop grid gap-4 pb-4 text-sm md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="font-bold text-accent">Entradas — {brl(m.entradasCents)}</span>
                    {m.entradas.map((e, i) => (
                      <span key={i} className="flex justify-between gap-2">
                        <span className="truncate">
                          {dataCurta(e.data)} · {e.rotulo}
                          {e.estimado && " (estimado)"}
                        </span>
                        <span>{brl(e.valorCents)}</span>
                      </span>
                    ))}
                    {m.paraReservaCents > 0 && <span className="hint">{brl(m.paraReservaCents)} vão direto para a reserva e não contam na sobra.</span>}
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="font-bold text-warn-text">Saídas — {brl(m.saidasCents)}</span>
                    {m.faturas.map((f) => (
                      <details key={f.cartaoId + f.fatura}>
                        <summary className="flex cursor-pointer justify-between gap-2">
                          <span className="truncate">
                            {dataCurta(f.vencimento)} · Fatura {f.cartao}
                          </span>
                          <span>{brl(f.valorCents)}</span>
                        </summary>
                        <span className="flex flex-col border-l-2 border-line pl-3 text-xs text-muted">
                          {f.composicao.map((c, i) => (
                            <span key={i} className="flex justify-between gap-2">
                              <span className="truncate">
                                {c.rotulo}
                                {c.estimado && " (estimado)"}
                              </span>
                              <span>{brl(c.valorCents)}</span>
                            </span>
                          ))}
                        </span>
                      </details>
                    ))}
                    {m.saidas
                      .filter((s) => s.tipo !== "fatura")
                      .map((s, i) => (
                        <span key={i} className="flex justify-between gap-2">
                          <span className="truncate">
                            {dataCurta(s.data)} · {s.rotulo}
                          </span>
                          <span>{brl(s.valorCents)}</span>
                        </span>
                      ))}
                    {m.desconhecidos.length > 0 && <span className="hint">Sem valor ainda: {m.desconhecidos.join(", ")}.</span>}
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ol>
        <p className="hint">Sobra = entradas − saídas do mês. Toque num mês para ver de onde vem cada valor. O salário entra no 1º dia útil.</p>
      </Secao>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Secao titulo="Compromissos todo mês" id="compromissos">
          {ativos.length === 0 ? (
            <p className="text-sm text-muted">Cadastre o que se repete todo mês: aluguel, gasolina, academia, assinaturas, uma receita fixa.</p>
          ) : (
            <ul className="flex flex-col">
              {ativos.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3 first:border-t-0">
                  <span className="min-w-0">
                    <span className="block font-bold">{c.description}</span>
                    <span className="hint">
                      {c.businessDay ? `${c.dayOfMonth}º dia útil` : `dia ${c.dayOfMonth}`} · {c.accountName}
                      {c.endMonth ? ` · até ${mesCurto(c.endMonth)}` : ""}
                    </span>
                  </span>
                  <span className={`font-extrabold ${c.kind === "receita" ? "text-accent" : ""}`}>
                    {c.kind === "receita" ? "+" : ""}
                    {brl(c.amountCents)}
                  </span>
                  <details className="w-full">
                    <summary className="hint cursor-pointer">Encerrar ou excluir</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <FormAcao action={encerrarCompromisso} botao="Encerrar" primario={false}>
                        <input type="hidden" name="id" value={c.id} />
                        <Campo rotulo="Último mês" className="w-36">
                          <input type="month" name="ultimo" defaultValue={deslocarMes(mesAtual, -1) < c.startMonth ? c.startMonth : mesAtual} className="input" />
                        </Campo>
                      </FormAcao>
                      <FormAcao action={excluirCompromisso} botao="Excluir" primario={false}>
                        <input type="hidden" name="id" value={c.id} />
                      </FormAcao>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          {encerrados.length > 0 && <p className="hint">{encerrados.length} encerrado(s): {encerrados.map((c) => c.description).join(", ")}.</p>}
          <Abrir rotulo="Novo compromisso" primario>
            <FormAcao action={criarCompromisso} botao="Salvar compromisso">
              <Campo rotulo="Descrição" className="w-full">
                <input name="description" required maxLength={120} className="input" placeholder="Ex.: Academia" />
              </Campo>
              <Campo rotulo="Tipo" className="w-32">
                <select name="kind" className="input">
                  <option value="despesa">Saída</option>
                  <option value="receita">Entrada</option>
                </select>
              </Campo>
              <Campo rotulo="Valor" className="w-32">
                <input name="valor" inputMode="decimal" required className="input" />
              </Campo>
              <Campo rotulo="Conta ou cartão" className="min-w-40 flex-1">
                <select name="accountId" className="input">
                  <OpcoesConta contas={contas} filtro={(a) => accountGroup(a.type) !== "beneficio" || a.type === "vale_refeicao"} />
                </select>
              </Campo>
              <Campo rotulo="Dia" className="w-20">
                <input name="dia" type="number" min={1} max={31} defaultValue={5} className="input" />
              </Campo>
              <Campo rotulo="Contagem" className="w-36">
                <select name="tipoDia" className="input">
                  <option value="corrido">Dia do mês</option>
                  <option value="util">Dia útil</option>
                </select>
              </Campo>
              <Campo rotulo="Desde" className="w-36">
                <input type="month" name="inicio" defaultValue={mesAtual} className="input" />
              </Campo>
              <Campo rotulo="Até (opcional)" className="w-36">
                <input type="month" name="fim" className="input" />
              </Campo>
              <Campo rotulo="Categoria" className="min-w-40 flex-1">
                <select name="categoryId" className="input">
                  <OpcoesCategoria arvore={arvore} />
                </select>
              </Campo>
            </FormAcao>
            <p className="hint">No cartão, o compromisso entra na fatura do ciclo em que cai o dia. Ex.: 5º dia útil para quem recebe no começo do mês.</p>
          </Abrir>
        </Secao>

        <Secao titulo="Entradas e saídas previstas" id="previstos" acao={<Link href="/eventos" className="text-sm font-bold text-accent">Eventos</Link>}>
          {soltos.length === 0 ? (
            <p className="text-sm text-muted">13º, férias, IPVA, um reembolso esperado, a venda de algo. Cada um com o grau de certeza.</p>
          ) : (
            <ul className="flex flex-col">
              {soltos.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3 first:border-t-0">
                  <span className="min-w-0">
                    <span className="block font-bold">{x.description}</span>
                    <span className="hint">
                      {dataCurta(x.date)} · {CERTEZA[x.certainty]} · {STATUS[x.status]}
                      {x.accountName ? ` · ${x.accountName}` : ""}
                      {x.installments > 1 ? ` · ${x.installments}x` : ""}
                      {x.toReserve ? " · vai para a reserva" : ""}
                    </span>
                  </span>
                  <span className={`font-extrabold ${x.kind === "receita" ? "text-accent" : ""}`}>{x.amountCents === null ? "Sem valor" : `${x.kind === "receita" ? "+" : ""}${brl(x.amountCents)}`}</span>
                  <div className="flex w-full flex-wrap gap-2">
                    {x.status === "previsto" && (
                      <FormAcao action={statusPrevisto} botao="Confirmar" primario={false}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="status" value="confirmado" />
                      </FormAcao>
                    )}
                    <FormAcao action={statusPrevisto} botao={x.kind === "receita" ? "Recebido" : "Pago"} primario={false}>
                      <input type="hidden" name="id" value={x.id} />
                      <input type="hidden" name="status" value="realizado" />
                    </FormAcao>
                    <FormAcao action={excluirPrevisto} botao="Excluir" primario={false}>
                      <input type="hidden" name="id" value={x.id} />
                    </FormAcao>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">Marcar como pago tira o item da projeção: registre o lançamento de verdade em Movimentações.</p>
          <Abrir rotulo="Novo previsto" primario>
            <FormAcao action={criarPrevisto} botao="Salvar previsto">
              <Campo rotulo="Descrição" className="w-full">
                <input name="description" required maxLength={120} className="input" placeholder="Ex.: 13º salário" />
              </Campo>
              <Campo rotulo="Tipo" className="w-32">
                <select name="kind" className="input">
                  <option value="receita">Entrada</option>
                  <option value="despesa">Saída</option>
                </select>
              </Campo>
              <Campo rotulo="Valor" className="w-32">
                <input name="valor" inputMode="decimal" className="input" placeholder="vazio = não sei" />
              </Campo>
              <Campo rotulo="Data" className="w-40">
                <input type="date" name="date" required defaultValue={hoje} className="input" />
              </Campo>
              <Campo rotulo="Certeza" className="w-32">
                <select name="certainty" className="input">
                  <option value="certa">Certa</option>
                  <option value="provavel">Provável</option>
                  <option value="incerta">Incerta</option>
                </select>
              </Campo>
              <Campo rotulo="Conta ou cartão" className="min-w-40 flex-1">
                <select name="accountId" className="input">
                  <OpcoesConta contas={contas} filtro={(a) => accountGroup(a.type) !== "beneficio"} />
                </select>
              </Campo>
              <Campo rotulo="Parcelas" className="w-24">
                <input name="parcelas" type="number" min={1} max={48} defaultValue={1} className="input" />
              </Campo>
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                <input type="checkbox" name="toReserve" className="h-4 w-4 accent-[var(--accent)]" />
                Guardar na reserva
              </label>
            </FormAcao>
          </Abrir>
        </Secao>
      </div>
    </>
  );
}
