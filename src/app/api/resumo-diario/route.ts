import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { todayISO } from "@/lib/dates";
import { enviarResumos } from "@/server/daily";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Chamada 1x por dia pela Vercel Cron (vercel.json), às 7h de Brasília: gera o resumo de cada usuário,
 * grava e manda a notificação. Também mantém o Supabase gratuito ativo (ele pausa após ~7 dias sem uso).
 * Se CRON_SECRET estiver configurado na Vercel, só a própria Vercel consegue chamar.
 */
export async function GET(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const r = await enviarResumos(db, todayISO());
  return NextResponse.json({ ok: true, ...r, em: new Date().toISOString() });
}
