import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/**
 * Convenções
 * - Todo valor monetário é inteiro em centavos (bigint), nunca float.
 * - Toda tabela tem user_id: o app filtra por ele e o RLS do Supabase também (supabase/rls.sql).
 */

export const institutionKind = pgEnum("institution_kind", ["banco", "beneficio", "corretora", "outro"]);

export const accountType = pgEnum("account_type", [
  "corrente",
  "salario",
  "poupanca",
  "dinheiro",
  "cartao_credito",
  "vale_refeicao",
  "vale_transporte",
  "auxilio_saude",
  "investimento",
]);

export const categoryKind = pgEnum("category_kind", ["despesa", "receita", "investimento"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const institutions = pgTable(
  "institutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    kind: institutionKind("kind").notNull().default("banco"),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [unique("institutions_user_name").on(t.userId, t.name)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    type: accountType("type").notNull(),
    openingBalanceCents: bigint("opening_balance_cents", { mode: "number" }).notNull().default(0),
    openingDate: date("opening_date", { mode: "string" }),
    // Só cartão de crédito
    creditLimitCents: bigint("credit_limit_cents", { mode: "number" }),
    closingDay: smallint("closing_day"),
    dueDay: smallint("due_day"),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique("accounts_user_name").on(t.userId, t.name),
    index("accounts_user_idx").on(t.userId),
    index("accounts_institution_idx").on(t.institutionId),
    check("accounts_closing_day", sql`${t.closingDay} is null or ${t.closingDay} between 1 and 31`),
    check("accounts_due_day", sql`${t.dueDay} is null or ${t.dueDay} between 1 and 31`),
    check(
      "accounts_card_fields",
      sql`${t.type} = 'cartao_credito' or (${t.creditLimitCents} is null and ${t.closingDay} is null and ${t.dueDay} is null)`,
    ),
    check("accounts_limit_positive", sql`${t.creditLimitCents} is null or ${t.creditLimitCents} >= 0`),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    kind: categoryKind("kind").notNull().default("despesa"),
    // Despesa essencial entra no cálculo da reserva de emergência
    essential: boolean("essential").notNull().default(false),
    color: text("color").notNull().default("#5A6470"),
    icon: text("icon").notNull().default("tag"),
    sortOrder: integer("sort_order").notNull().default(0),
    system: boolean("system").notNull().default(false),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique("categories_user_parent_name").on(t.userId, t.parentId, t.name).nullsNotDistinct(),
    index("categories_user_idx").on(t.userId),
    index("categories_parent_idx").on(t.parentId),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: uuid("entity_id"),
    details: jsonb("details"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_user_at_idx").on(t.userId, t.at)],
);

export type Institution = typeof institutions.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type AccountType = (typeof accountType.enumValues)[number];
export type InstitutionKind = (typeof institutionKind.enumValues)[number];
export type CategoryKind = (typeof categoryKind.enumValues)[number];
