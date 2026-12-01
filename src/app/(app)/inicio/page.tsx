import type { Metadata } from "next";
import Link from "next/link";
import { Mascote } from "@/components/Mascote";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { situacao } from "@/lib/budget";
import {
  daysBetween,
  formatFullDate,
  formatShortDate,
  greeting,
  nextPayday,
  payCycle,
  todayISO,
} from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { getBalanceSummary, listAccounts } from "@/server/accounts";
import { listReimbursements } from "@/server/benefits";
import { listBudgets } from "@/server/budget";
import { faturaAberta, getStatement, listCards } from "@/server/cards";
import { listTransactions, monthSummary } from "@/server/transactions";
import { projetar } from "@/server/projection";
import {
  gerarResumo,
  resumoDoDia,
  salvarResumo,
  type ItemResumo,
} from "@/server/brief";
import { getSettings } from "@/server/settings";
import { getClima } from "@/server/weather";
import { mesCurto } from "@/components/plano";
import { LinhaLancamento } from "../movimentacoes/LinhaLancamento";

export const metadata: Metadata = { title: "Início" };

function Mais({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export default async function InicioPage({
  searchParams,
}: {
  searchParams: Promise<{ senha?: string }>;
}) {
  const { senha } = await searchParams;
  const user = await requireUser();
  const hoje = todayISO();
  const mesAtual = hoje.slice(0, 7);
  const [
    resumo,
    contas,
    clima,
    mes,
    cartoes,
    reembolsos,
    limites,
    recentes,
    plano,
  ] = await Promise.all([
    getBalanceSummary(db, user.id),
    listAccounts(db, user.id),
    getClima(),
    monthSummary(db, user.id, mesAtual),
    listCards(db, user.id),
    listReimbursements(db, user.id),
    listBudgets(db, user.id),
    listTransactions(db, user.id, { mes: mesAtual }),
    projetar(db, user.id, { hoje, meses: 12 }),
  ]);
  // Resumo do dia: o das 7h (cron) ou, se ainda não existe, gerado agora a partir da mesma projeção
  const cfgResumo = await getSettings(db, user.id);
  let resumoDia = cfgResumo.dailyBrief
    ? await resumoDoDia(db, user.id, hoje)
    : null;
  if (cfgResumo.dailyBrief && !resumoDia && contas.length > 0) {
    try {
      const r = await gerarResumo(db, user.id, hoje, plano);
      await salvarResumo(db, user.id, r);
      resumoDia = { ...r, enviados: 0 };
    } catch (err) {
      console.error("resumo", err);
    }
  }
  const faturas = await Promise.all(
    cartoes.map((c) =>
      getStatement(db, user.id, c.id, faturaAberta(c, hoje), hoje).then(
        (f) => ({ c, f }),
      ),
    ),
  );
  const salario = nextPayday(hoje);
  const faltam = daysBetween(hoje, salario);
  const ciclo = payCycle(hoje);
  const total = Math.max(1, daysBetween(ciclo.start, ciclo.end));
  const cicloPct = Math.min(
    100,
    Math.max(0, Math.round((daysBetween(ciclo.start, hoje) / total) * 100)),
  );
  const semContas = contas.length === 0;
  const temVR = contas.some((c) => c.type === "vale_refeicao");
  const temVT = contas.some((c) => c.type === "vale_transporte");
  const limitePor = new Map(limites.map((l) => [l.categoryId, l.limitCents]));
  const alertas = mes.porCategoria
    .map((c) => ({ ...c, limite: c.id ? (limitePor.get(c.id) ?? null) : null }))
    .filter((c) => c.limite && situacao(c.totalCents, c.limite) !== "ok");
  const aReceber = reembolsos.filter((r) => r.status === "enviado");
  const aEnviar = reembolsos.filter((r) => r.status === "a_enviar");
  const maiorCategoria = Math.max(
    1,
    ...mes.porCategoria.map((c) => c.totalCents),
  );

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted">
            {greeting()}
            {user.name ? `, ${user.name}` : ""}
            {!user.name && (
              <Link href="/ajustes" className="ml-2 font-bold text-accent">
                Definir nome
              </Link>
            )}
          </p>
          <h1 className="text-[22px] font-extrabold leading-tight tracking-tight first-letter:uppercase lg:text-3xl">
            {formatFullDate(hoje)}
          </h1>
        </div>
        <div className="flex gap-2">
          <Link href="/importar" className="btn hidden sm:inline-flex">
            Importar extrato
          </Link>
          <Link
            href="/movimentacoes/nova"
            className="btn btn-primary"
            aria-label="Novo lançamento"
          >
            <Mais />
            <span className="hidden sm:inline">Novo lançamento</span>
          </Link>
        </div>
      </header>

      {senha === "ok" && (
        <p
          role="status"
          className="pop rounded-xl bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-strong"
        >
          Senha alterada. Use a nova senha no próximo acesso.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <section
          aria-label="Dinheiro livre"
          className="rise flex flex-col justify-between gap-4 overflow-hidden rounded-3xl bg-hero p-5 text-hero-text md:col-span-2 lg:p-7"
        >
          <div className="flex items-end justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm text-hero-muted">
                Dinheiro livre em conta
              </span>
              <span className="text-4xl font-extrabold tracking-tight lg:text-5xl">
                {formatBRL(resumo.livreCents)}
              </span>
              <span className="text-sm font-semibold text-mint">
                {plano.reservaHojeCents > 0
                  ? `${formatBRL(plano.disponivelHojeCents)} livres de verdade, fora a reserva de ${formatBRL(plano.reservaHojeCents)}`
                  : "Benefícios e cartões ficam fora deste valor"}
              </span>
            </div>
            <div className="-mb-1 -mr-2 shrink-0">
              <span className="lg:hidden">
                <Mascote estado="trabalhando" tamanho={112} clima={clima} />
              </span>
              <span className="hidden lg:block">
                <Mascote estado="trabalhando" tamanho={176} clima={clima} />
              </span>
            </div>
          </div>
          {clima && (
            <p className="flex flex-wrap items-center gap-x-3 border-t border-white/10 pt-3 text-xs text-hero-muted">
              <span className="font-bold text-hero-text">
                {clima.temperatura}° — {clima.descricao}
              </span>
              {clima.minima !== null && clima.maxima !== null && (
                <span>
                  mín {clima.minima}° / máx {clima.maxima}°
                </span>
              )}
              <span className="ml-auto">{clima.local}</span>
            </p>
          )}
        </section>

        <section
          aria-label="Próximo salário"
          className="rise card flex flex-col gap-3 p-5 [animation-delay:60ms]"
        >
          <span className="font-extrabold">Próximo salário</span>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-extrabold leading-none tracking-tight">
              {faltam === 0 ? "Hoje" : faltam}
            </span>
            <span className="text-sm font-semibold text-muted">
              {faltam === 0 ? "" : faltam === 1 ? "dia — " : "dias — "}
              {formatShortDate(salario, true)}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-label="Quanto do ciclo salarial já passou"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={cicloPct}
          >
            <div
              className="bar-in h-full rounded-full bg-accent"
              style={{ width: `${cicloPct}%` }}
            />
          </div>
          <span className="hint">
            Ciclo de {formatShortDate(ciclo.start)} a{" "}
            {formatShortDate(ciclo.end)}, já com feriados e fins de semana
          </span>
          <div className="mt-auto flex flex-col gap-2">
            {mes.aConfirmar > 0 && (
              <Link
                href="/movimentacoes?filtro=a-confirmar"
                className="flex items-center justify-between rounded-xl bg-warn-soft px-3 py-2.5 text-sm font-bold text-warn-text"
              >
                <span>
                  {mes.aConfirmar}{" "}
                  {mes.aConfirmar === 1 ? "lançamento" : "lançamentos"} a
                  confirmar
                </span>
                <span>Conferir</span>
              </Link>
            )}
            {aEnviar.length > 0 && (
              <Link
                href="/beneficios"
                className="flex items-center justify-between rounded-xl bg-warn-soft px-3 py-2.5 text-sm font-bold text-warn-text"
              >
                <span>
                  {aEnviar.length}{" "}
                  {aEnviar.length === 1 ? "reembolso" : "reembolsos"} para
                  enviar ao RH
                </span>
                <span>Ver</span>
              </Link>
            )}
          </div>
        </section>
      </div>

      {resumoDia &&
        resumoDia.itens.some(
          (i) => i.tipo !== "verba" && i.tipo !== "alerta",
        ) && (
          <section
            aria-label="Resumo de hoje"
            className="rise card flex flex-col gap-2 p-5"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-extrabold">Resumo de hoje</h2>
              <Link href="/ajustes/automacao" className="hint">
                Notificações
              </Link>
            </div>
            <ul className="flex flex-col">
              {resumoDia.itens
                .filter((i) => i.tipo !== "verba" && i.tipo !== "alerta")
                .map((i: ItemResumo, n: number) => (
                  <li key={n} className="border-t border-line first:border-t-0">
                    <Link
                      href={i.href}
                      className="flex items-start gap-3 py-2.5 text-sm"
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.tom === "alerta" ? "bg-warn" : i.tom === "bom" ? "bg-accent" : "bg-muted/50"}`}
                      />
                      <span
                        className={
                          i.tom === "alerta"
                            ? "font-semibold text-warn-text"
                            : ""
                        }
                      >
                        {i.texto}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        )}

      {(plano.faltaCaixa || plano.tocaReserva) && (
        <Link
          href="/planejamento"
          className="pop flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn-text"
        >
          {plano.faltaCaixa ? (
            <span>
              <strong>
                Falta de caixa em {formatShortDate(plano.faltaCaixa.data)}
              </strong>
              : o saldo previsto fica em{" "}
              {formatBRL(plano.faltaCaixa.valorCents)}.
            </span>
          ) : (
            <span>
              <strong>
                Em {formatShortDate(plano.tocaReserva!.data)} o saldo encosta na
                reserva
              </strong>{" "}
              ({formatBRL(plano.tocaReserva!.valorCents)} em conta).
            </span>
          )}
          <span className="ml-auto font-bold">Ver planejamento</span>
        </Link>
      )}

      <section
        aria-label="Planejamento em uma olhada"
        className="rise card grid grid-cols-2 gap-x-4 gap-y-5 p-5 [animation-delay:120ms] lg:grid-cols-5"
      >
        <Link href="/planejamento" className="flex flex-col gap-0.5">
          <span className="hint">Ainda pode gastar no cartão</span>
          <span className="text-xl font-extrabold tracking-tight">
            {plano.verba.fixoCents
              ? formatBRL(plano.verba.restanteCents)
              : "Definir verba"}
          </span>
          <span className="hint">
            {plano.verba.fechaEm
              ? `até ${formatShortDate(plano.verba.fechaEm)}`
              : "gastos livres até a fatura fechar"}
          </span>
        </Link>
        <Link href="/reserva" className="flex flex-col gap-0.5">
          <span className="hint">Reserva</span>
          <span className="text-xl font-extrabold tracking-tight">
            {formatBRL(plano.reservaHojeCents)}
          </span>
          <span className="hint">
            {plano.autonomiaMeses !== null
              ? `${plano.autonomiaMeses.toFixed(1).replace(".", ",")} meses de autonomia`
              : "autonomia a calcular"}
          </span>
        </Link>
        <Link href="/planejamento" className="flex flex-col gap-0.5">
          <span className="hint">Mês mais apertado</span>
          <span
            className={`text-xl font-extrabold tracking-tight ${plano.maisApertado && plano.maisApertado.sobraCents < 0 ? "text-warn-text" : ""}`}
          >
            {plano.maisApertado
              ? formatBRL(plano.maisApertado.sobraCents)
              : "—"}
          </span>
          <span className="hint">
            {plano.maisApertado
              ? `sobra em ${mesCurto(plano.maisApertado.mes)}`
              : ""}
          </span>
        </Link>
        <Link href="/cartoes" className="flex flex-col gap-0.5">
          <span className="hint">Próximo vencimento</span>
          <span className="text-xl font-extrabold tracking-tight">
            {plano.proximoVencimento
              ? formatBRL(plano.proximoVencimento.valorCents)
              : "Nenhum"}
          </span>
          <span className="hint">
            {plano.proximoVencimento
              ? `${plano.proximoVencimento.cartao}, ${formatShortDate(plano.proximoVencimento.vencimento)}`
              : ""}
          </span>
        </Link>
        <Link href="/cartoes" className="flex flex-col gap-0.5">
          <span className="hint">Fim das parcelas</span>
          <span className="text-xl font-extrabold tracking-tight">
            {plano.ultimaParcela
              ? mesCurto(plano.ultimaParcela)
              : "Sem parcelas"}
          </span>
          <span className="hint">
            menor saldo: {formatBRL(plano.menorSaldo.valorCents)} em{" "}
            {formatShortDate(plano.menorSaldo.data)}
          </span>
        </Link>
      </section>

      {semContas ? (
        <Link href="/contas" className="card border-dashed p-5 text-sm">
          <span className="block font-bold">
            Comece cadastrando suas contas
          </span>
          <span className="text-muted">
            Bradesco, Nubank, XP e Pluxee já estão na lista de instituições.
            Depois, importe a fatura e o extrato.
          </span>
        </Link>
      ) : (
        <section
          aria-label="Benefícios e cartões"
          className="rise grid grid-cols-2 gap-3 [animation-delay:80ms] lg:grid-cols-4"
        >
          {temVR && (
            <Link
              href="/beneficios"
              className="card flex flex-col gap-1 p-4 hover:border-muted"
            >
              <span className="text-[13px] font-bold text-muted">
                Vale-refeição
              </span>
              <span className="text-lg font-extrabold lg:text-xl">
                {formatBRL(resumo.beneficiosCents.vale_refeicao ?? 0)}
              </span>
              <span className="hint">Recarga por volta do dia 20</span>
            </Link>
          )}
          {temVT && (
            <Link
              href="/beneficios"
              className="card flex flex-col gap-1 p-4 hover:border-muted"
            >
              <span className="text-[13px] font-bold text-muted">
                Vale-transporte
              </span>
              <span className="text-lg font-extrabold lg:text-xl">
                {formatBRL(resumo.beneficiosCents.vale_transporte ?? 0)}
              </span>
              <span className="hint">Saldo do cartão</span>
            </Link>
          )}
          {faturas.map(({ c, f }) => (
            <Link
              key={c.id}
              href={`/cartoes/${c.id}`}
              className="card flex flex-col gap-1 p-4 hover:border-muted"
            >
              <span className="truncate text-[13px] font-bold text-muted">
                Fatura {c.name}
              </span>
              <span className="text-lg font-extrabold text-warn-text lg:text-xl">
                {formatBRL(f.totalCents)}
              </span>
              <span className="hint">
                Fecha {formatShortDate(f.fechamento)} — vence{" "}
                {formatShortDate(f.vencimento)}
              </span>
            </Link>
          ))}
          {(aReceber.length > 0 || !temVR) && (
            <Link
              href="/beneficios"
              className="card flex flex-col gap-1 p-4 hover:border-muted"
            >
              <span className="text-[13px] font-bold text-muted">
                Reembolsos a receber
              </span>
              <span className="text-lg font-extrabold lg:text-xl">
                {formatBRL(aReceber.reduce((s, r) => s + r.eligibleCents, 0))}
              </span>
              <span className="hint">
                {aReceber.length
                  ? `${aReceber.length} enviado${aReceber.length > 1 ? "s" : ""} ao RH`
                  : "Auxílio-saúde"}
              </span>
            </Link>
          )}
        </section>
      )}

      {alertas.length > 0 && (
        <Link
          href="/orcamento"
          className="pop flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn-text"
        >
          <strong>Orçamento:</strong>
          {alertas.map((a) => (
            <span key={a.id}>
              {a.nome} em {Math.round((a.totalCents / a.limite!) * 100)}%
            </span>
          ))}
          <span className="ml-auto font-bold">Ver orçamento</span>
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-label="Este mês"
          className="rise card flex flex-col gap-4 p-5 [animation-delay:160ms]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[17px] font-extrabold">Este mês até agora</h2>
            <Link href="/orcamento" className="text-sm font-bold text-accent">
              Orçamento
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col">
              <span className="hint">Entradas</span>
              <span className="text-xl font-extrabold text-accent lg:text-2xl">
                {formatBRL(mes.receitasCents)}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="hint">Despesas</span>
              <span className="text-xl font-extrabold lg:text-2xl">
                {formatBRL(mes.despesasCents)}
              </span>
            </div>
          </div>
          {mes.porCategoria.length > 0 ? (
            <ul
              aria-label="Para onde foi o dinheiro"
              className="flex flex-col gap-3"
            >
              {mes.porCategoria.slice(0, 6).map((c) => {
                const limite = c.id ? limitePor.get(c.id) : undefined;
                const base = limite ?? maiorCategoria;
                return (
                  <li key={c.id ?? "sem"} className="flex flex-col gap-1.5">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-sm"
                          style={{ background: c.cor }}
                        />
                        {c.nome}
                      </span>
                      <span>
                        <strong>{formatBRL(c.totalCents)}</strong>
                        {limite && (
                          <span className="text-muted">
                            {" "}
                            de {formatBRL(limite)}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="bar-in h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.round((c.totalCents / base) * 100))}%`,
                          background:
                            limite && c.totalCents > limite
                              ? "var(--warn)"
                              : c.cor,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Link
              href="/movimentacoes/nova"
              className="rounded-xl border border-dashed border-line p-3 text-sm text-muted"
            >
              Nenhuma despesa registrada neste mês.{" "}
              <span className="font-bold text-accent">
                Registrar a primeira
              </span>
            </Link>
          )}
          <p className="hint">
            Pagar a fatura é transferência entre suas contas: não entra em
            despesas. Reembolsos abatem a despesa original.
            {mes.pagoPorTerceirosCents > 0 &&
              ` Gastos em contas de outras pessoas ficam fora: ${formatBRL(mes.pagoPorTerceirosCents)} neste mês.`}
          </p>
        </section>

        <section
          aria-label="Últimos lançamentos"
          className="rise card flex flex-col overflow-hidden [animation-delay:200ms]"
        >
          <div className="flex items-baseline justify-between gap-2 p-5 pb-3">
            <h2 className="text-[17px] font-extrabold">Últimos lançamentos</h2>
            <Link
              href="/movimentacoes"
              className="text-sm font-bold text-accent"
            >
              Ver todos
            </Link>
          </div>
          {recentes.length > 0 ? (
            <ul>
              {recentes.slice(0, 7).map((t) => (
                <LinhaLancamento key={t.id} t={t} compacto />
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-5 text-sm text-muted">
              Nada lançado neste mês ainda.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
