"use server";

import type { EstadoForm } from "@/components/FormAcao";
import { db } from "@/db/client";
import { formatBRL } from "@/lib/money";
import { installmentInput, transactionInput } from "@/lib/validation";
import { campo, executar, TELAS_PLANO } from "@/server/acao";
import { createInstallmentPlan } from "@/server/cards";
import { createTransaction } from "@/server/transactions";

const reais = (c: number) => formatBRL(c).replace("R$", "").replace(/ /g, "").trim();

/** "Transformar em compra real": grava a opção escolhida no simulador (só aqui algo é salvo). */
export async function comprarDeVerdade(_p: EstadoForm, f: FormData): Promise<EstadoForm> {
  return executar(
    async (u) => {
      const parcelas = campo.inteiro(f, "parcelas", 1);
      const base = { accountId: campo.uuid(f, "accountId"), description: campo.texto(f, "descricao"), date: campo.data(f, "data"), categoryId: campo.texto(f, "categoryId") };
      if (parcelas >= 2) {
        const i = installmentInput.parse({ ...base, modo: "parcela", valor: reais(campo.valor(f, "parcela")!), parcelas: String(parcelas) });
        await createInstallmentPlan(db, u, i);
      } else {
        const t = transactionInput.parse({ ...base, kind: "despesa", amount: reais(campo.valor(f, "valor")!), status: "pago" });
        await createTransaction(db, u, t);
      }
    },
    "Compra registrada",
    [...TELAS_PLANO, "/contas"],
  );
}
