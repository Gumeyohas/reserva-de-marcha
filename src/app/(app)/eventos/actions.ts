"use server";

import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { campo, executar, TELAS_PLANO } from "@/server/acao";
import { createEvent, deleteEvent } from "@/server/planning";

export async function criarEvento(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      createEvent(db, u, {
        name: campo.texto(f, "name"),
        startDate: campo.data(f, "inicio"),
        endDate: campo.opcional(f, "fim"),
        budgetCents: campo.valor(f, "orcamento", false),
        notes: campo.opcional(f, "notes"),
      }),
    "Evento criado",
    TELAS_PLANO,
  );
}

export async function excluirEvento(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => deleteEvent(db, u, campo.uuid(f, "id")), "Evento excluído", TELAS_PLANO);
}
