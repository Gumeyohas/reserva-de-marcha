import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import type { DB } from "./types";
import { urlDoBanco } from "./url";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não configurada");
  return postgres(urlDoBanco(url), {
    prepare: false,
    max: Number(process.env.DB_POOL_MAX ?? 3),
    // Funções serverless congelam entre requisições: fechar conexões ociosas
    // evita reaproveitar um socket morto (outra causa de consulta presa).
    idle_timeout: 20,
    max_lifetime: 60 * 5,
    connect_timeout: 10,
  });
}

const sql = globalForDb.sql ?? connect();
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;

export const db: DB = drizzle(sql, { schema }) as unknown as DB;
