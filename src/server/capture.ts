import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { DB } from "@/db/types";
import { accounts, transactions, userSettings } from "@/db/schema";
import { todayISO } from "@/lib/dates";
import { formatBRL, parseBRL } from "@/lib/money";
import { transactionInput } from "@/lib/validation";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { createTransaction, suggestCategory } from "./transactions";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Cria (ou troca) a chave do Atalho. A chave só é mostrada agora; guardamos apenas o hash. */
export async function gerarChaveCaptura(db: DB, userId: string): Promise<string> {
  const token = "rdm_" + randomBytes(24).toString("base64url");
  const valores = { captureTokenHash: hash(token), captureTokenHint: token.slice(-4), updatedAt: new Date() };
  await db
    .insert(userSettings)
    .values({ userId, ...valores })
    .onConflictDoUpdate({ target: userSettings.userId, set: valores });
  await audit(db, userId, "update", "capture_token", userId, { hint: valores.captureTokenHint });
  return token;
}

export async function revogarChaveCaptura(db: DB, userId: string) {
  await db.update(userSettings).set({ captureTokenHash: null, captureTokenHint: null, updatedAt: new Date() }).where(eq(userSettings.userId, userId));
  await audit(db, userId, "update", "capture_token", userId, { revogada: true });
}

/** Dono da chave, ou null. */
export async function usuarioDaChave(db: DB, token: string): Promise<string | null> {
  const t = token.trim();
  if (!/^rdm_[A-Za-z0-9_-]{20,}$/.test(t)) return null;
  const [r] = await db.select({ userId: userSettings.userId }).from(userSettings).where(eq(userSettings.captureTokenHash, hash(t)));
  return r?.userId ?? null;
}

/**
 * Valor como o Atalho manda: número (12.34) ou texto ("R$ 12,34", "R$1.234,56", "12.34", "12,3").
 * Devolve centavos (positivo) ou null.
 */
export function valorDoAtalho(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(Math.abs(v) * 100) : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/R\$|BRL|\s| /gi, "").replace(/^-/, "");
  if (!s) return null;
  let c: number | null;
  if (s.includes(",")) c = parseBRL(s);
  else if (/^\d+(\.\d{1,2})$/.test(s)) c = Math.round(Number(s) * 100);
  else c = parseBRL(s);
  return c && c > 0 ? c : null;
}

export interface CompraAtalho {
  valor: unknown;
  estabelecimento?: unknown;
  cartao?: unknown;
}

export interface Capturada {
  id: string;
  duplicada: boolean;
  valorCents: number;
  descricao: string;
  conta: string;
  contaId: string;
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Conta da compra: pelo nome na Carteira; se não houver, pelo nome da conta; se só um cartão estiver ligado, ele. */
async function contaDaCompra(db: DB, userId: string, cartao: string) {
  const contas = (await db.select().from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.archived, false)))).filter((a) => a.type !== "terceiros");
  const alvo = normal(cartao);
  if (alvo) {
    const porCarteira = contas.find((a) => a.walletName && normal(a.walletName) === alvo);
    if (porCarteira) return porCarteira;
    const porNome = contas.filter((a) => normal(a.name) === alvo || (a.walletName && alvo.includes(normal(a.walletName))));
    if (porNome.length === 1) return porNome[0]!;
  }
  const ligadas = contas.filter((a) => a.walletName);
  if (ligadas.length === 1 && !alvo) return ligadas[0]!;
  throw new DomainError(
    alvo ? `O cartão "${cartao}" não está ligado a nenhuma conta. Em Ajustes → Apple Pay, escreva esse nome no campo da conta.` : "O Atalho não mandou o cartão. Confira o passo a passo em Ajustes → Apple Pay.",
  );
}

/** Registra uma compra do Apple Pay. Repetições do Atalho em até 15 minutos não duplicam. */
export async function capturarCompra(db: DB, userId: string, compra: CompraAtalho, agora = new Date()): Promise<Capturada> {
  const valorCents = valorDoAtalho(compra.valor);
  if (!valorCents) throw new DomainError("Valor da compra inválido");
  const descricao = texto(compra.estabelecimento, 120) || "Compra no Apple Pay";
  const conta = await contaDaCompra(db, userId, texto(compra.cartao, 80));

  const [repetida] = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.accountId, conta.id),
        eq(transactions.amountCents, valorCents),
        eq(transactions.description, descricao),
        // Relógio do banco: repetições do Atalho chegam em segundos ou minutos
        sql`${transactions.createdAt} >= now() - interval '15 minutes'`,
        sql`${transactions.deletedAt} is null`,
      ),
    )
    .orderBy(desc(transactions.createdAt))
    .limit(1);
  if (repetida) return { id: repetida.id, duplicada: true, valorCents, descricao, conta: conta.name, contaId: conta.id };

  const sugestao = await suggestCategory(db, userId, descricao);
  const input = transactionInput.parse({
    kind: "despesa",
    accountId: conta.id,
    amount: formatBRL(valorCents).replace("R$", "").replace(/ /g, "").trim(),
    date: todayISO(agora),
    description: descricao,
    categoryId: sugestao?.categoryId ?? "",
    paymentMethod: conta.type === "cartao_credito" ? "credito" : conta.type === "vale_refeicao" ? "beneficio" : "debito",
    // Sem categoria aprendida, fica "a confirmar" para você revisar em Movimentações
    aConfirmar: sugestao ? "" : "on",
    notes: "Apple Pay (Atalho)",
  });
  const t = await createTransaction(db, userId, input);
  return { id: t.id, duplicada: false, valorCents, descricao, conta: conta.name, contaId: conta.id };
}

/** Liga (ou desliga, com nome vazio) uma conta a um cartão da Carteira. */
export async function definirNomeNaCarteira(db: DB, userId: string, accountId: string, nome: string) {
  const v = nome.replace(/\s+/g, " ").trim().slice(0, 80) || null;
  const r = await db
    .update(accounts)
    .set({ walletName: v, updatedAt: new Date() })
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .returning({ id: accounts.id });
  if (!r.length) throw new DomainError("Conta não encontrada");
}
