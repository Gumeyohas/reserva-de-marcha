/**
 * Restaura um backup exportado pelo app (Ajustes → Exportar dados) num banco VAZIO.
 * Uso: DATABASE_URL=... USER_ID=<uuid do usuário no Supabase Auth> npx tsx scripts/restaurar.ts backup.json
 */
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import type { DB } from "../src/db/types";
import { restaurarBackup } from "../src/server/backup";

const [arquivo] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
const userId = process.env.USER_ID;
if (!arquivo || !url || !userId) throw new Error("Uso: DATABASE_URL=... USER_ID=... npx tsx scripts/restaurar.ts backup.json");

const sql = postgres(url, { max: 1, prepare: false });
const db = drizzle(sql, { schema }) as unknown as DB;
await restaurarBackup(db, userId, JSON.parse(readFileSync(arquivo, "utf8")));
await sql.end();
console.log("Backup restaurado.");
