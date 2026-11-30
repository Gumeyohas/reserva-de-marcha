"use server";

import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { campo, executar, TELAS_PLANO } from "@/server/acao";
import { DomainError } from "@/server/errors";
import { cancelSale, createBucket, createSale, moveReserve, receiveSale } from "@/server/reserve";

const TELAS = [...TELAS_PLANO, "/contas"];

export async function criarReserva(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      createBucket(db, u, {
        name: campo.texto(f, "name"),
        kind: f.get("kind") === "planejada" ? "planejada" : "emergencia",
        targetCents: campo.valor(f, "meta", false),
      }),
    "Reserva criada",
    TELAS,
  );
}

/** Guardar (+) ou usar (−) dinheiro da reserva, sempre com o motivo. */
export async function moverReserva(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  const usar = f.get("sentido") === "usar";
  return executar(
    async (u) => {
      const v = campo.valor(f, "valor")!;
      if (!v) throw new DomainError("Informe um valor maior que zero");
      await moveReserve(db, u, { bucketId: campo.uuid(f, "bucketId"), date: campo.data(f, "date"), amountCents: usar ? -v : v, reason: campo.texto(f, "reason") });
    },
    usar ? "Uso registrado" : "Valor guardado",
    TELAS,
  );
}

export async function criarVenda(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      createSale(db, u, {
        description: campo.texto(f, "description"),
        originalCents: campo.valor(f, "original", false),
        saleCents: campo.valor(f, "venda")!,
        expectedDate: campo.opcional(f, "previsto"),
        planId: campo.uuidOpcional(f, "planId"),
        bucketId: campo.uuidOpcional(f, "bucketId"),
      }),
    "Venda registrada",
    TELAS,
  );
}

export async function receberVenda(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    (u) =>
      receiveSale(db, u, campo.uuid(f, "id"), {
        accountId: campo.uuid(f, "accountId"),
        date: campo.data(f, "date"),
        amountCents: campo.valor(f, "valor", false) ?? undefined,
      }),
    "Venda recebida",
    TELAS,
  );
}

export async function cancelarVenda(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar((u) => cancelSale(db, u, campo.uuid(f, "id")), "Venda cancelada", TELAS);
}
