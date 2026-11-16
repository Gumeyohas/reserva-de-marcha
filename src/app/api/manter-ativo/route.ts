import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";

export const dynamic = "force-dynamic";

/**
 * Chamada 1x por dia pela Vercel Cron (vercel.json). Uma consulta mínima ao banco evita que o
 * Supabase gratuito pause o projeto por inatividade (ele pausa após ~7 dias sem uso).
 * Se CRON_SECRET estiver configurado na Vercel, só a própria Vercel consegue chamar.
 */
export async function GET(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  await db.execute(sql`select 1`);
  return NextResponse.json({ ok: true, em: new Date().toISOString() });
}
