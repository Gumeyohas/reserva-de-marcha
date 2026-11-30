import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { requireUser } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { exportarDados, lancamentosCsv } from "@/server/backup";

/** Baixa todos os dados do usuário: ?formato=json (completo, restaurável) ou ?formato=csv (lançamentos). */
export async function GET(req: Request) {
  const user = await requireUser();
  const formato = new URL(req.url).searchParams.get("formato") === "csv" ? "csv" : "json";
  const hoje = todayISO();
  if (formato === "csv") {
    return new NextResponse(await lancamentosCsv(db, user.id), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="reserva-de-marcha-lancamentos-${hoje}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  const dump = await exportarDados(db, user.id, process.env.NEXT_PUBLIC_APP_VERSION ?? "");
  return new NextResponse(JSON.stringify(dump), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="reserva-de-marcha-backup-${hoje}.json"`,
      "cache-control": "no-store",
    },
  });
}
