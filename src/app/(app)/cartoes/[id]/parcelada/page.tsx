import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { faturaAberta, listCards } from "@/server/cards";
import { carregarOpcoes } from "../../../movimentacoes/opcoes";
import { InstallmentForm } from "./InstallmentForm";

export const metadata: Metadata = { title: "Compra parcelada" };

export default async function ParceladaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [cards, { categorias }] = await Promise.all([listCards(db, user.id), carregarOpcoes(user.id)]);
  const card = cards.find((c) => c.id === id);
  if (!card) notFound();
  const hoje = todayISO();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header className="flex items-center gap-2">
        <Link href={`/cartoes/${id}`} aria-label="Voltar para a fatura" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Compra parcelada</h1>
          <p className="text-sm text-muted">{card.name}</p>
        </div>
      </header>
      <InstallmentForm cardId={id} closingDay={card.closingDay} dueDay={card.dueDay} faturaAtual={faturaAberta(card, hoje)} hoje={hoje} categorias={categorias} disponivelCents={card.disponivelCents} />
    </div>
  );
}
