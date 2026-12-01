import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { formatShortDate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { capturarCompra, usuarioDaChave } from "@/server/capture";
import { DomainError } from "@/server/errors";
import { projetar } from "@/server/projection";

export const dynamic = "force-dynamic";

/**
 * Recebe uma compra do Apple Pay mandada pelo Atalho do iPhone (automação "Carteira/Transação").
 * Autenticação: cabeçalho `Authorization: Bearer <chave>` (a chave é criada em Ajustes → Apple Pay).
 * Corpo JSON: { valor, estabelecimento, cartao }. Responde { ok, mensagem } para o Atalho mostrar.
 */
export async function POST(request: NextRequest) {
  const chave = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const userId = chave ? await usuarioDaChave(db, chave) : null;
  if (!userId) return NextResponse.json({ ok: false, mensagem: "Chave inválida. Gere uma nova em Ajustes → Apple Pay." }, { status: 401 });

  let corpo: Record<string, unknown>;
  try {
    corpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, mensagem: "O Atalho não mandou os dados da compra." }, { status: 400 });
  }

  try {
    const c = await capturarCompra(db, userId, { valor: corpo.valor, estabelecimento: corpo.estabelecimento, cartao: corpo.cartao });
    let mensagem = `${formatBRL(c.valorCents)} em ${c.descricao} · ${c.conta}`;
    if (c.duplicada) mensagem = `Já registrada: ${mensagem}`;
    try {
      const p = await projetar(db, userId, { hoje: todayISO(), meses: 2 });
      if (p.verba.fixoCents && p.verba.cartaoId === c.contaId) {
        mensagem += `\nAinda pode gastar ${formatBRL(p.verba.restanteCents)}${p.verba.fechaEm ? ` até ${formatShortDate(p.verba.fechaEm)}` : ""}.`;
      }
    } catch (err) {
      console.error(err);
    }
    return NextResponse.json({ ok: true, mensagem, id: c.id, duplicada: c.duplicada });
  } catch (err) {
    if (err instanceof DomainError) return NextResponse.json({ ok: false, mensagem: err.message }, { status: 422 });
    console.error(err);
    return NextResponse.json({ ok: false, mensagem: "Não foi possível registrar. Lance pelo app." }, { status: 500 });
  }
}
