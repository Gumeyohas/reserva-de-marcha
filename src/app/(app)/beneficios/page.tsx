import type { Metadata } from "next";
import Link from "next/link";
import { FormAcao } from "@/components/FormAcao";
import { db } from "@/db/client";
import { accountGroup } from "@/lib/accounts";
import { requireUser } from "@/lib/auth";
import { DIA_LIMITE_RH, prazoRH, STATUS_REEMBOLSO } from "@/lib/benefits";
import { formatShortDate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { listAccounts } from "@/server/accounts";
import { benefitOverview, healthExpensesWithoutRequest, listReimbursements } from "@/server/benefits";
import { desfazerRecebido, excluirPedido, marcarEnviado, marcarNegado, marcarRecebido, pedirReembolso } from "./actions";

export const metadata: Metadata = { title: "Benefícios" };

const TOM = {
  warn: "bg-warn-soft text-warn-text",
  accent: "bg-accent-soft text-accent-strong",
  ok: "bg-surface-2 text-accent",
  muted: "bg-surface-2 text-muted",
} as const;

function reais(c: number) {
  return formatBRL(c).replace("R$", "").trim();
}

function Barra({ pct, alerta }: { pct: number; alerta?: boolean }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className={`bar-in h-full rounded-full ${alerta ? "bg-warn" : "bg-accent"}`} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

export default async function BeneficiosPage() {
  const user = await requireUser();
  const hoje = todayISO();
  const [ov, pedidos, semPedido, contas] = await Promise.all([
    benefitOverview(db, user.id, hoje),
    listReimbursements(db, user.id),
    healthExpensesWithoutRequest(db, user.id, hoje),
    listAccounts(db, user.id),
  ]);
  const livres = contas.filter((c) => accountGroup(c.type) === "livre");
  const contaSalario = livres.find((c) => c.type === "salario") ?? livres[0];
  const saude = ov.saude;
  const pctSaude = saude.limiteCents ? Math.round((saude.usadoCents / saude.limiteCents) * 100) : 0;
  const prazo = prazoRH(hoje);
  const saldoVR = contas.filter((c) => c.type === "vale_refeicao").reduce((s, c) => s + c.balanceCents, 0);
  const saldoVT = contas.filter((c) => c.type === "vale_transporte").reduce((s, c) => s + c.balanceCents, 0);
  const vrUsado = ov.vr.reduce((s, c) => s + c.usadoCents, 0);
  const vrEntrou = ov.vr.reduce((s, c) => s + c.entrouCents, 0);
  const vtUsado = ov.vt.reduce((s, c) => s + c.usadoCents, 0);
  const vtEntrou = ov.vt.reduce((s, c) => s + c.entrouCents, 0);

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold tracking-tight lg:text-3xl">Benefícios</h1>
        <p className="text-sm text-muted">Auxílio-saúde, VR e VT ficam fora do dinheiro livre. Reembolso compensa a despesa médica, não é receita.</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-label="Auxílio-saúde" className="rise card flex flex-col gap-3 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-extrabold">Auxílio-saúde</h2>
            <Link href="/ajustes" className="text-xs font-bold text-muted hover:text-ink">
              Limite {formatBRL(saude.limiteCents)}/mês
            </Link>
          </div>
          <div>
            <span className="hint">Disponível neste mês</span>
            <div className="text-3xl font-extrabold tracking-tight">{formatBRL(saude.disponivelCents)}</div>
          </div>
          <Barra pct={pctSaude} alerta={pctSaude >= 80} />
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="hint">Usado no mês</dt>
              <dd className="font-bold">{formatBRL(saude.usadoCents)}</dd>
            </div>
            <div>
              <dt className="hint">A receber</dt>
              <dd className="font-bold text-accent">{formatBRL(saude.aReceberCents)}</dd>
            </div>
          </dl>
          <p className="hint">
            Envie a nota e o comprovante ao RH até {formatShortDate(prazo)} para receber no próximo salário.
            {saude.proximaPrevisao && ` Próximo reembolso previsto: ${formatShortDate(saude.proximaPrevisao)}.`}
          </p>
        </section>

        <section aria-label="Vale-refeição" className="rise card flex flex-col gap-3 p-5 [animation-delay:60ms]">
          <h2 className="font-extrabold">Vale-refeição</h2>
          {ov.vr.length === 0 ? (
            <Link href="/contas" className="text-sm text-muted">
              Cadastre a conta do VR (tipo “Vale-refeição”) em <span className="font-bold text-accent">Contas</span>.
            </Link>
          ) : (
            <>
              <div>
                <span className="hint">Saldo</span>
                <div className="text-3xl font-extrabold tracking-tight">{formatBRL(saldoVR)}</div>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="hint">Gasto no mês</dt>
                  <dd className="font-bold">{formatBRL(vrUsado)}</dd>
                </div>
                <div>
                  <dt className="hint">Recarga no mês</dt>
                  <dd className="font-bold">{formatBRL(vrEntrou)}</dd>
                </div>
              </dl>
              <p className="hint">
                Próxima recarga por volta de {formatShortDate(ov.recargaVR)}. Até lá, dá {formatBRL(Math.max(0, Math.floor(saldoVR / ov.diasAteRecarga)))} por dia.
              </p>
            </>
          )}
        </section>

        <section aria-label="Vale-transporte" className="rise card flex flex-col gap-3 p-5 [animation-delay:120ms]">
          <h2 className="font-extrabold">Vale-transporte</h2>
          {ov.vt.length === 0 ? (
            <Link href="/contas" className="text-sm text-muted">
              Cadastre a conta do VT (tipo “Vale-transporte”) em <span className="font-bold text-accent">Contas</span>.
            </Link>
          ) : (
            <>
              <div>
                <span className="hint">Saldo</span>
                <div className="text-3xl font-extrabold tracking-tight">{formatBRL(saldoVT)}</div>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="hint">Créditos no mês</dt>
                  <dd className="font-bold">{formatBRL(vtEntrou)}</dd>
                </div>
                <div>
                  <dt className="hint">Usado no mês</dt>
                  <dd className="font-bold">{formatBRL(vtUsado)}</dd>
                </div>
              </dl>
            </>
          )}
          <p className="hint">
            Transporte pago com dinheiro próprio neste mês: <strong className="text-ink">{formatBRL(ov.vtComplementoCents)}</strong>
          </p>
        </section>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Pedidos de reembolso" className="card overflow-hidden">
          <div className="flex items-baseline justify-between gap-2 px-5 pb-3 pt-5">
            <h2 className="text-[17px] font-extrabold">Pedidos de reembolso</h2>
            <span className="hint">Prazo do RH: dia {DIA_LIMITE_RH}</span>
          </div>
          {pedidos.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-sm text-muted">
              Nenhum pedido ainda. Lance a consulta ou o exame em Movimentações com a categoria Saúde e peça o reembolso ao lado ou na página do lançamento.
            </p>
          ) : (
            <ul>
              {pedidos.map((p) => {
                const st = STATUS_REEMBOLSO[p.status];
                return (
                  <li key={p.id} className="flex flex-col gap-3 border-t border-line px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col">
                        <Link href={`/movimentacoes/${p.expenseId}`} className="truncate font-bold hover:underline">
                          {p.description}
                        </Link>
                        <span className="hint">
                          {p.expenseDate ? formatShortDate(p.expenseDate) : "Sem data"} — pago {formatBRL(p.expenseCents)}, elegível {formatBRL(p.eligibleCents)}
                          {p.anexos > 0 ? ` — ${p.anexos} comprovante${p.anexos > 1 ? "s" : ""}` : " — sem comprovante anexado"}
                        </span>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${TOM[st.tom]}`}>{st.label}</span>
                    </div>
                    {p.status === "enviado" && (
                      <p className="text-sm">
                        Enviado em {p.sentDate ? formatShortDate(p.sentDate) : "—"}. Previsão: <strong>{p.expectedDate ? formatShortDate(p.expectedDate, true) : "—"}</strong>
                      </p>
                    )}
                    {p.status === "recebido" && (
                      <p className="text-sm">
                        Recebido {formatBRL(p.receivedCents ?? 0)} em {p.receivedDate ? formatShortDate(p.receivedDate) : "—"}
                        {(p.receivedCents ?? 0) < p.eligibleCents && <span className="text-warn-text"> (menos que o elegível)</span>}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3">
                      {p.status === "a_enviar" && (
                        <FormAcao action={marcarEnviado} botao="Marcar enviado">
                          <input type="hidden" name="id" value={p.id} />
                          <label className="field">
                            Enviei ao RH em
                            <input type="date" name="sentDate" defaultValue={hoje} max={hoje} className="input" />
                          </label>
                        </FormAcao>
                      )}
                      {p.status === "enviado" && (
                        <FormAcao action={marcarRecebido} botao="Registrar recebimento">
                          <input type="hidden" name="id" value={p.id} />
                          <label className="field w-32">
                            Valor recebido
                            <input name="amount" inputMode="decimal" defaultValue={reais(p.eligibleCents)} className="input" />
                          </label>
                          <label className="field">
                            Em
                            <input type="date" name="date" defaultValue={p.expectedDate && p.expectedDate <= hoje ? p.expectedDate : hoje} className="input" />
                          </label>
                          <label className="field">
                            Conta
                            <select name="accountId" defaultValue={contaSalario?.id} className="input">
                              {livres.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </FormAcao>
                      )}
                      {p.status === "enviado" && (
                        <FormAcao action={marcarNegado} botao="RH negou" primario={false}>
                          <input type="hidden" name="id" value={p.id} />
                        </FormAcao>
                      )}
                      {p.status === "recebido" && (
                        <FormAcao action={desfazerRecebido} botao="Desfazer recebimento" primario={false}>
                          <input type="hidden" name="id" value={p.id} />
                        </FormAcao>
                      )}
                      {(p.status === "a_enviar" || p.status === "negado") && (
                        <FormAcao action={excluirPedido} botao="Excluir pedido" primario={false}>
                          <input type="hidden" name="id" value={p.id} />
                        </FormAcao>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Despesas de saúde sem pedido" className="card flex flex-col gap-3 p-5 lg:sticky lg:top-8">
          <h2 className="text-[17px] font-extrabold">Despesas de saúde sem pedido</h2>
          {semPedido.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma nos últimos 4 meses. Consultas, exames e farmácia lançados com a categoria Saúde aparecem aqui.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {semPedido.map((t) => (
                <li key={t.id} className="flex flex-col gap-2 rounded-xl border border-line p-3">
                  <div className="flex justify-between gap-2 text-sm">
                    <Link href={`/movimentacoes/${t.id}`} className="truncate font-bold hover:underline">
                      {t.description}
                    </Link>
                    <span className="shrink-0 font-bold">{formatBRL(t.amountCents)}</span>
                  </div>
                  <span className="hint">{t.date ? formatShortDate(t.date, true) : "Sem data"}</span>
                  <FormAcao action={pedirReembolso} botao="Pedir reembolso">
                    <input type="hidden" name="expenseId" value={t.id} />
                    <label className="field w-32">
                      Valor elegível
                      <input name="eligible" inputMode="decimal" defaultValue={reais(t.amountCents)} className="input" />
                    </label>
                  </FormAcao>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
