import { describe, expect, it } from "vitest";
import { seedUser } from "@/db/seed";
import { accountInput, installmentInput, transactionInput } from "@/lib/validation";
import { createAccount, listAccounts } from "@/server/accounts";
import { exportarDados, lancamentosCsv, restaurarBackup } from "@/server/backup";
import { commitments, createInstallmentPlan } from "@/server/cards";
import { listInstitutions } from "@/server/institutions";
import { createCommitment } from "@/server/planning";
import { createBucket, moveReserve, reserveTotal } from "@/server/reserve";
import { createTransaction, monthSummary } from "@/server/transactions";
import { createTestDb } from "./helpers/db";

describe("backup", () => {
  it("exporta tudo e restaura num banco vazio com os mesmos números", async () => {
    const U = "00000000-0000-4000-8000-0000000000b1";
    const origem = await createTestDb();
    await seedUser(origem.db, U);
    const inst = (await listInstitutions(origem.db, U))[0]!.id;
    const conta = await createAccount(origem.db, U, accountInput.parse({ name: "Conta", institutionId: inst, type: "corrente", openingBalance: "1.000,00" }));
    const card = await createAccount(origem.db, U, accountInput.parse({ name: "Cartão", institutionId: inst, type: "cartao_credito", closingDay: "28", dueDay: "5" }));
    await createTransaction(origem.db, U, transactionInput.parse({ kind: "despesa", accountId: conta.id, amount: "12,34", description: 'Café; "especial"', date: "2026-11-10" }));
    await createInstallmentPlan(origem.db, U, installmentInput.parse({ accountId: card.id, description: "Compra", valor: "600,00", parcelas: "3", date: "2026-11-10" }));
    await createCommitment(origem.db, U, { description: "Fixo", kind: "despesa", amountCents: 1000, accountId: conta.id, categoryId: null, dayOfMonth: 5, businessDay: false, startMonth: "2026-12", endMonth: null });
    const b = await createBucket(origem.db, U, { name: "Emergência", kind: "emergencia", targetCents: null });
    await moveReserve(origem.db, U, { bucketId: b.id, date: "2026-11-10", amountCents: 50000, reason: "teste" });

    const dump = JSON.parse(JSON.stringify(await exportarDados(origem.db, U, "0.9.0")));
    expect(dump.tabelas.transactions).toHaveLength(2);
    const csv = await lancamentosCsv(origem.db, U);
    expect(csv).toContain('"Café; ""especial"""');
    expect(csv).toContain("12,34");

    const destino = await createTestDb();
    await seedUser(destino.db, U);
    await restaurarBackup(destino.db, U, dump);
    const saldos = async (db: typeof origem.db) => (await listAccounts(db, U)).map((a) => [a.name, a.balanceCents]);
    expect(await saldos(destino.db)).toEqual(await saldos(origem.db));
    expect(await monthSummary(destino.db, U, "2026-12")).toEqual(await monthSummary(origem.db, U, "2026-12"));
    expect((await commitments(destino.db, U, 4, "2026-11-30")).linhas).toEqual((await commitments(origem.db, U, 4, "2026-11-30")).linhas);
    expect(await reserveTotal(destino.db, U)).toBe(50000);
    await expect(restaurarBackup(destino.db, U, dump)).rejects.toThrow("já tem dados");
    await origem.close();
    await destino.close();
  });
});
