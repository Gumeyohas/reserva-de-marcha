import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { formatShortDate, nextPayday } from "@/lib/dates";
import { sair } from "../../entrar/actions";
import { definirTema } from "./actions";
import { NameForm } from "./NameForm";
import { IncomeForm } from "./IncomeForm";
import Link from "next/link";
import { db } from "@/db/client";
import { formatBRL } from "@/lib/money";
import { getSettings } from "@/server/settings";
import { ValorForm } from "./ValorForm";

export const metadata: Metadata = { title: "Ajustes" };

const REPO = "https://github.com/Gumeyohas/reserva-de-marcha";

function Grupo({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-extrabold text-muted">{titulo}</h2>
      <div className="card flex flex-col divide-y divide-line overflow-hidden">
        {children}
      </div>
    </section>
  );
}

function Linha({
  rotulo,
  valor,
  detalhe,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-col">
        <span className="text-[15px] font-semibold">{rotulo}</span>
        {detalhe && <span className="text-xs text-muted">{detalhe}</span>}
      </div>
      <span className="shrink-0 text-sm text-muted">{valor}</span>
    </div>
  );
}

export default async function AjustesPage() {
  const user = await requireUser();
  const tema = (await cookies()).get("tema")?.value ?? "sistema";
  const versao = process.env.NEXT_PUBLIC_APP_VERSION ?? "";
  const cfg = await getSettings(db, user.id);
  const renda = cfg.netIncomeCents;
  const reais = (c: number) =>
    formatBRL(c)
      .replace("R$ ", "")
      .replace(/\u00a0/g, "");

  return (
    <>
      <header className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-hero font-pixel text-lg text-mint"
        >
          {(user.name ?? user.email).charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight">Ajustes</h1>
          <p className="truncate text-sm text-muted">
            {user.name ?? user.email}
          </p>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Grupo titulo="Perfil">
            <div className="p-4">
              <NameForm name={user.name} />
            </div>
            <Linha rotulo="E-mail de acesso" valor={user.email} />
          </Grupo>

          <Grupo titulo="Aparência">
            <form action={definirTema} className="grid grid-cols-3 gap-2 p-4">
              {[
                ["sistema", "Sistema"],
                ["claro", "Claro"],
                ["escuro", "Escuro"],
              ].map(([v, l]) => (
                <button
                  key={v}
                  name="tema"
                  value={v}
                  aria-pressed={tema === v}
                  className="chip justify-center rounded-xl"
                >
                  {l}
                </button>
              ))}
            </form>
          </Grupo>

          <Grupo titulo="Finanças">
            <div className="p-4">
              <IncomeForm valor={renda ? reais(renda) : ""} />
            </div>
            <div className="p-4">
              <ValorForm
                campo="savingsGoal"
                rotulo="Meta de poupança por mês"
                valor={reais(cfg.savingsGoalCents)}
                dica="Começa em R$ 760 (20% do salário líquido). O Orçamento nunca sugere guardar dinheiro já comprometido."
              />
            </div>
            <div className="p-4">
              <ValorForm
                campo="healthAllowance"
                rotulo="Limite mensal do auxílio-saúde"
                valor={reais(cfg.healthAllowanceCents)}
                dica="Quanto o RH reembolsa por mês em despesas médicas. Usado em Benefícios."
              />
            </div>
            <Link href="/planejamento" className="flex min-h-12 items-center justify-between px-4 py-3 text-[15px] font-semibold">
              Verba de gastos livres
              <span className="text-sm text-muted">{cfg.freeSpendingCents ? `${formatBRL(cfg.freeSpendingCents)} por fatura` : "definir no Planejamento"}</span>
            </Link>
            <Link
              href="/categorias"
              className="flex min-h-12 items-center justify-between px-4 py-3 text-[15px] font-semibold"
            >
              Categorias
              <span className="text-sm text-muted">
                editar, criar, marcar essenciais
              </span>
            </Link>
          </Grupo>
        </div>
        <div className="flex flex-col gap-6">
          <Grupo titulo="Calendário financeiro">
            <Linha
              rotulo="Dia do salário"
              valor="1º dia útil"
              detalhe={`Próximo: ${formatShortDate(nextPayday(), true)} · considera fins de semana e feriados`}
            />
            <Linha
              rotulo="Recarga do VR"
              valor="dia 20 ou 21"
              detalhe="Pluxee"
            />
            <Linha
              rotulo="Prazo de reembolso no RH"
              valor="até o dia 20"
              detalhe="Recebido no salário seguinte"
            />
          </Grupo>

          <Grupo titulo="Automação">
            <Link href="/ajustes/automacao" className="flex min-h-12 items-center justify-between gap-3 px-4 py-3">
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">Apple Pay e resumo diário</span>
                <span className="text-xs text-muted">Compras por aproximação entram sozinhas; resumo das 7h com notificação</span>
              </span>
              <span className="text-sm font-bold text-accent">{cfg.captureTokenHint ? "Ligado" : "Configurar"}</span>
            </Link>
          </Grupo>

          <Grupo titulo="Seus dados">
            <a href="/api/exportar?formato=json" className="flex min-h-12 items-center justify-between gap-3 px-4 py-3" download>
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">Baixar backup completo</span>
                <span className="text-xs text-muted">Arquivo JSON com tudo; restaura com npm run db:restaurar</span>
              </span>
              <span className="text-sm font-bold text-accent">JSON</span>
            </a>
            <a href="/api/exportar?formato=csv" className="flex min-h-12 items-center justify-between gap-3 px-4 py-3" download>
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">Exportar lançamentos</span>
                <span className="text-xs text-muted">Planilha CSV (abre no Excel)</span>
              </span>
              <span className="text-sm font-bold text-accent">CSV</span>
            </a>
          </Grupo>

          <Grupo titulo="Segurança e privacidade">
            <Linha
              rotulo="Modo consulta"
              valor="Ativo"
              detalhe="O app nunca faz pagamentos, Pix, transferências, aplicações ou resgates"
            />
            <Linha
              rotulo="Onde ficam os dados"
              valor="São Paulo"
              detalhe="Seu projeto Supabase, protegido por RLS; só você acessa"
            />
            <form action={sair} className="p-4">
              <button className="btn w-full">Sair do app</button>
            </form>
          </Grupo>

          <Grupo titulo="Sobre">
            <Linha rotulo="Versão" valor={`v${versao}`} />
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 items-center justify-between gap-3 px-4 py-3"
            >
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">
                  Previsão do tempo
                </span>
                <span className="text-xs text-muted">
                  Dados da Open-Meteo (CC BY 4.0) · Rio de Janeiro
                </span>
              </span>
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-muted"
              >
                <path d="M7 17 17 7M8 7h9v9" />
              </svg>
            </a>
            <a
              href={`${REPO}/blob/main/CHANGELOG.md`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 items-center justify-between px-4 py-3 text-[15px] font-semibold"
            >
              Novidades desta versão
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-muted"
              >
                <path d="M7 17 17 7M8 7h9v9" />
              </svg>
            </a>
          </Grupo>
        </div>
      </div>
    </>
  );
}
