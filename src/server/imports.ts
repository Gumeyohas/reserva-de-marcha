import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { accounts, categories, importBatches, installmentPlans, merchantRules, transactions, type AccountType, type PaymentMethod } from "@/db/schema";
import type { DB } from "@/db/types";
import { faturaDaCompra, somarMeses } from "@/lib/card";
import { decodificar, ehOfx, lerCsv, lerOfx } from "@/lib/import/bancos";
import { ehFaturaNubank, lerFaturaNubank } from "@/lib/import/nubank";
import { ehExtratoPluxee, lerExtratoPluxee } from "@/lib/import/pluxee";
import type { ArquivoLido, LinhaImportada } from "@/lib/import/types";
import { merchantKey, sugerirCategoria } from "@/lib/merchant";
import { listAccounts } from "./accounts";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { aprender, balanceDeltas } from "./transactions";

// ---------------------------------------------------------------- Leitura do arquivo

/** Identifica o formato e lê o arquivo. PDFs: fatura Nubank e extrato Pluxee. Texto: OFX e CSV. */
export async function lerArquivo(bytes: Uint8Array): Promise<ArquivoLido> {
  const ehPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (ehPdf) {
    const { linhasDoPdf } = await import("@/lib/import/pdf");
    const linhas = await linhasDoPdf(bytes);
    if (ehFaturaNubank(linhas)) return lerFaturaNubank(linhas);
    if (ehExtratoPluxee(linhas)) return lerExtratoPluxee(linhas);
    throw new DomainError("PDF não reconhecido. Por enquanto: fatura do cartão Nubank e extrato Pluxee. Para bancos, use OFX ou CSV.");
  }
  const texto = decodificar(bytes);
  if (ehOfx(texto)) return lerOfx(texto);
  if (/[,;]/.test(texto.split(/\r?\n/)[0] ?? "")) {
    try {
      return lerCsv(texto);
    } catch (e) {
      throw new DomainError(e instanceof Error ? e.message : "CSV inválido");
    }
  }
  throw new DomainError("Formato não reconhecido. Envie PDF (fatura Nubank, extrato Pluxee), OFX ou CSV.");
}

// ---------------------------------------------------------------- Conferência

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 40);

/** Impressão digital estável: o mesmo lançamento importado de novo gera a mesma. */
export function impressaoDigital(accountId: string, l: LinhaImportada, ocorrencia: number): string {
  if (l.parcela) return sha(`plano|${accountId}|${normalizar(l.parcela.descricaoBase)}|${l.parcela.total}|${l.amountCents}`);
  if (l.externalId) return sha(`ext|${accountId}|${l.externalId}`);
  return sha(`lin|${accountId}|${l.date ?? "-"}|${l.kind}|${l.amountCents}|${normalizar(l.description)}|${ocorrencia}`);
}

export interface LinhaRevisao extends LinhaImportada {
  hash: string;
  categoryId: string | null;
  origemCategoria: "aprendido" | "palavra-chave" | null;
  duplicada: null | { motivo: "ja_importada" | "lancada_a_mao" | "parcelamento_existente"; detalhe: string };
  contraparteId: string | null;
}

export interface Revisao {
  formato: ArquivoLido["formato"];
  instituicao?: string;
  accountId: string;
  accountName: string;
  accountType: AccountType;
  meta: ArquivoLido["meta"];
  avisos: string[];
  linhas: LinhaRevisao[];
  saldoAtualCents: number;
}

function escolherConta(contas: Awaited<ReturnType<typeof listAccounts>>, arq: ArquivoLido, accountId?: string | null) {
  if (accountId) {
    const c = contas.find((x) => x.id === accountId);
    if (!c) throw new DomainError("Conta não encontrada");
    if (arq.contaSugerida && c.type !== arq.contaSugerida) {
      throw new DomainError(arq.contaSugerida === "cartao_credito" ? "Este arquivo é de cartão de crédito: escolha um cartão." : "Este arquivo é do VR: escolha a conta de vale-refeição.");
    }
    return c;
  }
  if (!arq.contaSugerida) throw new DomainError("Escolha a conta deste extrato.");
  const doTipo = contas.filter((c) => c.type === arq.contaSugerida);
  const daInstituicao = doTipo.filter((c) => arq.instituicao && normalizar(c.institutionName).includes(normalizar(arq.instituicao)));
  const escolhida = daInstituicao[0] ?? (doTipo.length === 1 ? doTipo[0] : undefined);
  if (!escolhida) {
    throw new DomainError(
      doTipo.length === 0
        ? arq.contaSugerida === "cartao_credito"
          ? "Cadastre o cartão Nubank em Contas (tipo Cartão de crédito) antes de importar a fatura."
          : "Cadastre a conta do VR em Contas (tipo Vale-refeição, instituição Pluxee) antes de importar."
        : "Escolha em qual conta importar.",
    );
  }
  return escolhida;
}

export async function prepararRevisao(db: DB, userId: string, arq: ArquivoLido, accountId?: string | null): Promise<Revisao> {
  const contas = await listAccounts(db, userId);
  const conta = escolherConta(contas, arq, accountId);
  const cartoes = contas.filter((c) => c.type === "cartao_credito");
  const contasDinheiro = contas.filter((c) => ["corrente", "salario", "poupanca"].includes(c.type));

  // Impressões digitais
  const vistos = new Map<string, number>();
  const linhas = arq.linhas.map((l) => {
    const chave = `${l.date}|${l.kind}|${l.amountCents}|${normalizar(l.description)}`;
    const oc = vistos.get(chave) ?? 0;
    vistos.set(chave, oc + 1);
    return { l, hash: impressaoDigital(conta.id, l, oc) };
  });

  const hashes = linhas.map((x) => x.hash);
  const datas = arq.linhas.map((l) => l.date).filter((d): d is string => !!d).sort();
  const desloca = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

  const [jaImportadas, candidatas, planos, regras, cats] = await Promise.all([
    hashes.length
      ? db
          .select({ h: transactions.importHash })
          .from(transactions)
          .where(and(eq(transactions.userId, userId), inArray(transactions.importHash, hashes), isNull(transactions.deletedAt)))
      : Promise.resolve([]),
    // Lançamentos feitos à mão nesta conta, no período (± 2 dias) ou sem data
    db
      .select({ id: transactions.id, date: transactions.date, amount: transactions.amountCents, kind: transactions.kind, description: transactions.description })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.deletedAt),
          isNull(transactions.importHash),
          or(eq(transactions.accountId, conta.id), eq(transactions.toAccountId, conta.id)),
          datas.length ? or(isNull(transactions.date), and(gte(transactions.date, desloca(datas[0]!, -2)), lte(transactions.date, desloca(datas.at(-1)!, 2)))) : undefined,
        ),
      ),
    db
      .select({ installments: installmentPlans.installments, key: transactions.merchantKey, description: transactions.description })
      .from(installmentPlans)
      .innerJoin(transactions, eq(transactions.id, installmentPlans.transactionId))
      .where(and(eq(installmentPlans.userId, userId), eq(installmentPlans.accountId, conta.id), isNull(transactions.deletedAt))),
    db.select({ merchantKey: merchantRules.merchantKey, categoryId: merchantRules.categoryId, hits: merchantRules.hits }).from(merchantRules).where(eq(merchantRules.userId, userId)),
    db.select({ id: categories.id, name: categories.name, archived: categories.archived, kind: categories.kind }).from(categories).where(eq(categories.userId, userId)),
  ]);

  const importadas = new Set(jaImportadas.map((x) => x.h));
  const usadas = new Set<string>();
  const saldo = (await balanceDeltas(db, userId)).get(conta.id) ?? 0;
  const tarifas = cats.find((c) => c.name === "Juros e tarifas" && !c.archived)?.id ?? null;

  const resultado: LinhaRevisao[] = linhas.map(({ l, hash }) => {
    let duplicada: LinhaRevisao["duplicada"] = null;
    if (importadas.has(hash)) {
      duplicada = { motivo: l.parcela ? "parcelamento_existente" : "ja_importada", detalhe: l.parcela ? "Este parcelamento já foi importado." : "Já importado antes." };
    } else if (l.parcela) {
      const k = merchantKey(l.parcela.descricaoBase);
      const p = planos.find((x) => x.installments === l.parcela!.total && (x.key === k || normalizar(x.description) === normalizar(l.parcela!.descricaoBase)));
      if (p) duplicada = { motivo: "parcelamento_existente", detalhe: `Já existe o parcelamento "${p.description}" em ${p.installments}x.` };
    } else {
      // Mesmo valor e tipo, data a até 2 dias (ou lançamento sem data): provável lançamento feito à mão
      const c = candidatas.find(
        (x) =>
          !usadas.has(x.id) &&
          x.amount === l.amountCents &&
          (x.kind === l.kind || (l.kind === "transferencia" && x.kind === "transferencia")) &&
          (x.date === null || (l.date !== null && Math.abs(Date.parse(x.date) - Date.parse(l.date)) <= 2 * 86_400_000)),
      );
      if (c) {
        usadas.add(c.id);
        duplicada = { motivo: "lancada_a_mao", detalhe: `Parece o lançamento "${c.description}"${c.date ? ` de ${c.date.split("-").reverse().join("/")}` : " (sem data)"}.` };
      }
    }

    let categoryId: string | null = null;
    let origemCategoria: LinhaRevisao["origemCategoria"] = null;
    if (l.kind !== "transferencia") {
      if (l.tipo === "tarifa" && tarifas) {
        categoryId = tarifas;
        origemCategoria = "palavra-chave";
      } else {
        const s = sugerirCategoria(l.description, regras, cats);
        const cat = s && cats.find((c) => c.id === s.categoryId);
        // Não sugere categoria de receita para despesa (e vice-versa)
        if (s && cat && (l.kind === "receita") === (cat.kind === "receita")) {
          categoryId = s.categoryId;
          origemCategoria = s.origem;
        }
      }
    }

    const contraparteId =
      l.kind === "transferencia" ? (conta.type === "cartao_credito" ? (contasDinheiro[0]?.id ?? null) : cartoes.length === 1 ? cartoes[0]!.id : null) : null;

    return { ...l, hash, categoryId, origemCategoria, duplicada, contraparteId, incluir: l.incluir && !duplicada };
  });

  return {
    formato: arq.formato,
    instituicao: arq.instituicao,
    accountId: conta.id,
    accountName: conta.name,
    accountType: conta.type,
    meta: arq.meta,
    avisos: arq.avisos,
    linhas: resultado,
    saldoAtualCents: conta.openingBalanceCents + saldo,
  };
}

// ---------------------------------------------------------------- Confirmação

export const confirmacaoInput = z.object({
  accountId: z.uuid(),
  formato: z.enum(["nubank_fatura", "pluxee", "ofx", "csv"]),
  fileName: z.string().trim().min(1).max(120),
  faturaMes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
  periodo: z.string().max(60).nullable(),
  ignorados: z.number().int().min(0),
  /** Saldo informado no extrato: ajusta o saldo inicial da conta para bater com ele. */
  ajustarSaldoCents: z.number().int().nullable(),
  linhas: z
    .array(
      z.object({
        hash: z.string().regex(/^[0-9a-f]{40}$/),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        description: z.string().trim().min(1).max(120),
        amountCents: z.number().int().positive(),
        kind: z.enum(["despesa", "receita", "transferencia"]),
        tipo: z.string().max(30),
        categoryId: z.uuid().nullable(),
        contraparteId: z.uuid().nullable(),
        parcela: z.object({ atual: z.number().int().min(1).max(48), total: z.number().int().min(2).max(48), descricaoBase: z.string().max(120) }).optional(),
        dataNaFatura: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .max(1000),
});
export type Confirmacao = z.infer<typeof confirmacaoInput>;

function metodo(tipoConta: AccountType, kind: string): PaymentMethod | null {
  if (kind === "transferencia") return "transferencia";
  if (tipoConta === "cartao_credito") return "credito";
  if (tipoConta === "vale_refeicao" || tipoConta === "vale_transporte") return "beneficio";
  return null;
}

export async function confirmarImportacao(db: DB, userId: string, c: Confirmacao) {
  const contas = await listAccounts(db, userId);
  const conta = contas.find((x) => x.id === c.accountId);
  if (!conta) throw new DomainError("Conta não encontrada");
  const idsContas = new Set(contas.map((x) => x.id));
  const catIds = [...new Set(c.linhas.map((l) => l.categoryId).filter((x): x is string => !!x))];
  if (catIds.length) {
    const ok = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.userId, userId), inArray(categories.id, catIds)));
    if (ok.length !== catIds.length) throw new DomainError("Categoria não encontrada");
  }
  for (const l of c.linhas) {
    if (l.kind === "transferencia" && (!l.contraparteId || !idsContas.has(l.contraparteId) || l.contraparteId === c.accountId)) {
      throw new DomainError(`Escolha a outra conta da transferência "${l.description}"`);
    }
    if (l.parcela && conta.type !== "cartao_credito") throw new DomainError("Parcelas só podem ser importadas em cartão de crédito");
  }

  return db.transaction(async (tx) => {
    const t = tx as unknown as DB;
    const [lote] = await tx
      .insert(importBatches)
      .values({ userId, accountId: c.accountId, formato: c.formato, fileName: c.fileName, periodo: c.periodo })
      .returning({ id: importBatches.id });
    let importados = 0;
    let parcelamentos = 0;
    let repetidos = 0;

    for (const l of c.linhas) {
      const key = l.kind === "transferencia" ? null : merchantKey(l.parcela?.descricaoBase ?? l.description);
      const ehTransf = l.kind === "transferencia";
      const base = {
        userId,
        kind: l.kind,
        accountId: ehTransf && conta.type === "cartao_credito" ? l.contraparteId! : c.accountId,
        toAccountId: ehTransf ? (conta.type === "cartao_credito" ? c.accountId : l.contraparteId) : null,
        date: l.date,
        description: l.parcela?.descricaoBase ?? l.description,
        merchantKey: key,
        categoryId: ehTransf ? null : l.categoryId,
        paymentMethod: metodo(conta.type, l.kind),
        importHash: l.hash,
        importBatchId: lote!.id,
      };

      if (l.parcela) {
        const restantes = l.parcela.total - l.parcela.atual + 1;
        const ref = l.date ?? l.dataNaFatura ?? null;
        const fatura = c.faturaMes ?? (ref ? faturaDaCompra(ref, conta.closingDay ?? 1) : null);
        if (!fatura) throw new DomainError("Não foi possível identificar a fatura das parcelas");
        const [nova] = await tx
          .insert(transactions)
          .values({
            ...base,
            amountCents: l.amountCents * restantes,
            notes: l.parcela.atual > 1 ? `Parcelado em ${l.parcela.total}x; ${l.parcela.atual - 1} parcela(s) paga(s) antes do app. Data da compra não informada na fatura.` : `Parcelado em ${l.parcela.total}x`,
          })
          .onConflictDoNothing({ target: [transactions.userId, transactions.importHash], where: sql`${transactions.importHash} is not null` })
          .returning({ id: transactions.id });
        if (!nova) {
          repetidos++;
          continue;
        }
        await tx.insert(installmentPlans).values({
          userId,
          accountId: c.accountId,
          transactionId: nova.id,
          totalCents: l.amountCents * l.parcela.total,
          installments: l.parcela.total,
          firstStatement: somarMeses(fatura, -(l.parcela.atual - 1)),
          paidBefore: l.parcela.atual - 1,
        });
        parcelamentos++;
      } else {
        const [nova] = await tx
          .insert(transactions)
          .values({ ...base, amountCents: l.amountCents })
          .onConflictDoNothing({ target: [transactions.userId, transactions.importHash], where: sql`${transactions.importHash} is not null` })
          .returning({ id: transactions.id });
        if (!nova) {
          repetidos++;
          continue;
        }
      }
      importados++;
      await aprender(t, userId, key, base.categoryId);
    }

    let ajuste: number | null = null;
    if (c.ajustarSaldoCents !== null) {
      const delta = (await balanceDeltas(t, userId)).get(c.accountId) ?? 0;
      const [acc] = await tx.select({ opening: accounts.openingBalanceCents }).from(accounts).where(and(eq(accounts.id, c.accountId), eq(accounts.userId, userId)));
      const novoInicial = c.ajustarSaldoCents - delta;
      ajuste = novoInicial - acc!.opening;
      await tx.update(accounts).set({ openingBalanceCents: novoInicial, updatedAt: new Date() }).where(and(eq(accounts.id, c.accountId), eq(accounts.userId, userId)));
    }

    await tx.update(importBatches).set({ importados, ignorados: c.ignorados + repetidos }).where(eq(importBatches.id, lote!.id));
    await audit(t, userId, "create", "import_batch", lote!.id, { formato: c.formato, importados, parcelamentos, repetidos, ajusteSaldo: ajuste });
    return { batchId: lote!.id, importados, parcelamentos, repetidos, ajusteSaldoCents: ajuste };
  });
}

export async function listBatches(db: DB, userId: string) {
  return db
    .select({
      id: importBatches.id,
      formato: importBatches.formato,
      fileName: importBatches.fileName,
      periodo: importBatches.periodo,
      importados: importBatches.importados,
      ignorados: importBatches.ignorados,
      createdAt: importBatches.createdAt,
      accountName: accounts.name,
      ativos: sql<number>`(select count(*)::int from ${transactions} where ${transactions.importBatchId} = ${importBatches.id} and ${transactions.deletedAt} is null)`,
    })
    .from(importBatches)
    .innerJoin(accounts, eq(accounts.id, importBatches.accountId))
    .where(eq(importBatches.userId, userId))
    .orderBy(desc(importBatches.createdAt))
    .limit(20);
}

/** Desfaz uma importação: tira do saldo e das telas tudo o que ela criou (exclusão lógica). */
export async function desfazerImportacao(db: DB, userId: string, batchId: string) {
  const [lote] = await db.select({ id: importBatches.id }).from(importBatches).where(and(eq(importBatches.id, batchId), eq(importBatches.userId, userId)));
  if (!lote) throw new DomainError("Importação não encontrada");
  const r = await db
    .update(transactions)
    .set({ deletedAt: new Date(), importHash: null })
    .where(and(eq(transactions.userId, userId), eq(transactions.importBatchId, batchId), isNull(transactions.deletedAt)))
    .returning({ id: transactions.id });
  await audit(db, userId, "archive", "import_batch", batchId, { removidos: r.length });
  return r.length;
}
