import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL não configurada");

// Migrações precisam de conexão direta (porta 5432), não do pooler de transações
const sql = postgres(url, { max: 1, prepare: false });
await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
await sql.unsafe(readFileSync("./supabase/rls.sql", "utf8"));
await sql.unsafe(readFileSync("./supabase/storage.sql", "utf8"));
await sql.end();
console.log("Migrações e políticas de acesso aplicadas.");
