import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Funciona tanto com postgres-js (produção) quanto com PGlite (testes). */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
