import type { Metadata } from "next";
import Link from "next/link";
import { Mascote } from "@/components/Mascote";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { formatBRL } from "@/lib/money";
import { getBalanceSummary, listAccounts } from "@/server/accounts";

export const metadata: Metadata = { title: "Início" };

function saudacao() {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default async function InicioPage() {
  const user = await requireUser();
  const [resumo, contas] = await Promise.all([getBalanceSummary(db, user.id), listAccounts(db, user.id)]);
  const mes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date());
  const semContas = contas.length === 0;

  return (
    <>
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-muted">{saudacao()}</p>
          <h1 className="text-2xl font-extrabold capitalize tracking-tight">{mes}</h1>
        </div>
      </header>

      <section aria-label="Dinheiro livre" className="rise flex flex-col gap-3 overflow-hidden rounded-3xl bg-hero p-5 text-hero-text">
        <div className="flex items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-hero-muted">Dinheiro livre em conta</span>
            <span className="text-4xl font-extrabold tracking-tight">{formatBRL(resumo.livreCents)}</span>
            <span className="text-sm font-semibold text-mint">Benefícios e cartões ficam fora deste valor</span>
          </div>
          <div className="-mb-1 -mr-2 shrink-0">
            <Mascote estado="trabalhando" tamanho={120} />
          </div>
        </div>
      </section>

      {semContas ? (
        <Link href="/contas" className="rise rounded-2xl border border-dashed border-line bg-surface p-4 text-sm">
          <span className="block font-bold">Comece cadastrando suas contas</span>
          <span className="text-muted">Bradesco, Nubank, XP e Pluxee já estão na lista de instituições.</span>
        </Link>
      ) : (
        <section aria-label="Benefícios e cartões" className="rise grid grid-cols-3 gap-2 [animation-delay:80ms]">
          {[
            { label: "VR", value: resumo.beneficiosCents.vale_refeicao },
            { label: "VT", value: resumo.beneficiosCents.vale_transporte },
            { label: "Cartões", value: resumo.cartaoDevedorCents, debt: true },
          ].map((c) => (
            <div key={c.label} className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-3">
              <span className="text-[11px] font-bold text-muted">{c.label}</span>
              <span className={`text-[15px] font-extrabold ${c.debt && (c.value ?? 0) > 0 ? "text-warn-text" : ""}`}>
                {c.value === undefined ? "—" : formatBRL(c.value)}
              </span>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Próximos módulos" className="rise flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 [animation-delay:160ms]">
        <span className="font-pixel text-xs text-accent">EM CONSTRUÇÃO</span>
        <p className="text-sm text-muted">
          Os próximos módulos trazem movimentações, cartões com parcelas, orçamento e a sua reserva de marcha — quantos meses você aguenta sem salário.
        </p>
      </section>
    </>
  );
}
