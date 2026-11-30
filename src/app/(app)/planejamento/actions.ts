"use server";

import { z } from "zod";
import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { campo, executar, TELAS_PLANO } from "@/server/acao";
import { DomainError } from "@/server/errors";
import { createCommitment, createPlanned, deleteCommitment, deletePlanned, endCommitment, setPlannedAmount, setPlannedStatus } from "@/server/planning";
import { setSettings } from "@/server/settings";

const certeza = z.enum(["certa", "provavel", "incerta"]);
const status = z.enum(["previsto", "confirmado", "realizado", "cancelado"]);

export async function criarCompromisso(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      createCommitment(db, u, {
        description: campo.texto(f, "description"),
        kind: f.get("kind") === "receita" ? "receita" : "despesa",
        amountCents: campo.valor(f, "valor")!,
        accountId: campo.uuid(f, "accountId"),
        categoryId: campo.uuidOpcional(f, "categoryId"),
        dayOfMonth: campo.inteiro(f, "dia", 1),
        businessDay: f.get("tipoDia") === "util",
        startMonth: campo.mes(f, "inicio")!,
        endMonth: campo.mes(f, "fim", false),
      }),
    "Compromisso salvo",
    TELAS_PLANO,
  );
}

/** Encerrar: o último mês em que ainda acontece (vazio encerra já). */
export async function encerrarCompromisso(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => endCommitment(db, u, campo.uuid(f, "id"), campo.mes(f, "ultimo", false)), "Compromisso encerrado", TELAS_PLANO);
}

export async function excluirCompromisso(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => deleteCommitment(db, u, campo.uuid(f, "id")), "Compromisso excluído", TELAS_PLANO);
}

export async function criarPrevisto(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      createPlanned(db, u, {
        description: campo.texto(f, "description"),
        kind: f.get("kind") === "receita" ? "receita" : "despesa",
        amountCents: campo.valor(f, "valor", false),
        date: campo.data(f, "date"),
        accountId: campo.uuidOpcional(f, "accountId"),
        installments: campo.inteiro(f, "parcelas", 1),
        certainty: certeza.catch("certa").parse(f.get("certainty")),
        eventId: campo.uuidOpcional(f, "eventId"),
        paidBy: campo.opcional(f, "paidBy"),
        toReserve: campo.sim(f, "toReserve"),
        categoryId: campo.uuidOpcional(f, "categoryId"),
      }),
    "Item salvo",
    TELAS_PLANO,
  );
}

export async function statusPrevisto(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  const s = status.parse(f.get("status"));
  const msg = { previsto: "Voltou para previsto", confirmado: "Confirmado", realizado: "Marcado como pago", cancelado: "Cancelado" }[s];
  return executar((u) => setPlannedStatus(db, u, campo.uuid(f, "id"), s), msg, TELAS_PLANO);
}

export async function valorPrevisto(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => setPlannedAmount(db, u, campo.uuid(f, "id"), campo.valor(f, "valor", false)), "Valor atualizado", TELAS_PLANO);
}

export async function excluirPrevisto(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => deletePlanned(db, u, campo.uuid(f, "id")), "Item excluído", TELAS_PLANO);
}

/** Verba fixa de gastos livres no cartão (vazio ou zero desliga). */
export async function salvarVerba(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    async (u) => {
      const valor = campo.valor(f, "valor", false);
      const cartao = campo.uuidOpcional(f, "cardId");
      if (valor && !cartao) throw new DomainError("Escolha o cartão da verba");
      await setSettings(db, u, { freeSpendingCents: valor || null, freeSpendingCardId: valor ? cartao : null });
    },
    "Verba salva",
    TELAS_PLANO,
  );
}
