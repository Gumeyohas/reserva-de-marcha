import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import type { DB } from "./types";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não configurada");
  // prepare:false é exigido pelo pooler de transações do Supabase
  return postgres(url, { prepare: false, max: Number(process.env.DB_POOL_MAX ?? 5) });
}

const sql = globalForDb.sql ?? connect();
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;

export const db: DB = drizzle(sql, { schema }) as unknown as DB;
