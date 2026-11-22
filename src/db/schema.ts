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
  uniqueIndex,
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
  /** Conta de outra pessoa (ex.: do pai) que o usuário usa: saldo não é dele e gastos ficam fora do orçamento. */
  "terceiros",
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


// ---------------------------------------------------------------- Módulo 2: movimentações

export const transactionKind = pgEnum("transaction_kind", ["receita", "despesa", "transferencia"]);

export const paymentMethod = pgEnum("payment_method", [
  "pix",
  "debito",
  "credito",
  "dinheiro",
  "boleto",
  "transferencia",
  "beneficio",
  "outro",
]);

/** pago: já afetou o saldo · pendente: vai acontecer/aguarda pagamento (não afeta o saldo). */
export const transactionStatus = pgEnum("transaction_status", ["pago", "pendente"]);

/** confirmado: conferido pelo usuário · a_confirmar: veio de anotação/importação e falta conferir. */
export const confirmation = pgEnum("confirmation", ["confirmado", "a_confirmar"]);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: transactionKind("kind").notNull(),
    /** Conta de origem (despesa, transferência) ou de destino (receita). */
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    /** Só em transferência: conta que recebe. Pagar fatura do cartão é uma transferência. */
    toAccountId: uuid("to_account_id").references(() => accounts.id, { onDelete: "restrict" }),
    /** Sempre positivo; o sentido vem de `kind`. */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Pode ficar vazia quando a data é desconhecida (nunca inventamos datas). */
    date: date("date", { mode: "string" }),
    description: text("description").notNull(),
    /** Chave normalizada do estabelecimento, usada para aprender a categoria. */
    merchantKey: text("merchant_key"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "restrict" }),
    paymentMethod: paymentMethod("payment_method"),
    status: transactionStatus("status").notNull().default("pago"),
    confirmation: confirmation("confirmation").notNull().default("confirmado"),
    recurring: boolean("recurring").notNull().default(false),
    notes: text("notes"),
    /** Impressão digital do lançamento importado (evita importar o mesmo lançamento duas vezes). */
    importHash: text("import_hash"),
    importBatchId: uuid("import_batch_id"),
    /** Crédito de reembolso: aponta a despesa que ele compensa (não conta como receita). */
    reimbursesId: uuid("reimburses_id").references((): AnyPgColumn => transactions.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("transactions_user_date_idx").on(t.userId, t.date),
    index("transactions_account_idx").on(t.accountId),
    index("transactions_to_account_idx").on(t.toAccountId),
    index("transactions_category_idx").on(t.categoryId),
    uniqueIndex("transactions_import_hash").on(t.userId, t.importHash).where(sql`${t.importHash} is not null`),
    index("transactions_import_batch_idx").on(t.importBatchId),
    index("transactions_reimburses_idx").on(t.reimbursesId),
    check("transactions_reimburses_shape", sql`${t.reimbursesId} is null or ${t.kind} = 'receita'`),
    check("transactions_amount_positive", sql`${t.amountCents} > 0`),
    check(
      "transactions_transfer_shape",
      sql`(${t.kind} = 'transferencia' and ${t.toAccountId} is not null and ${t.toAccountId} <> ${t.accountId} and ${t.categoryId} is null)
        or (${t.kind} <> 'transferencia' and ${t.toAccountId} is null)`,
    ),
  ],
);

/** O que o app aprendeu: estabelecimento → categoria, a partir das suas classificações. */
export const merchantRules = pgTable(
  "merchant_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    merchantKey: text("merchant_key").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    hits: integer("hits").notNull().default(1),
    ...timestamps,
  },
  (t) => [unique("merchant_rules_user_key").on(t.userId, t.merchantKey), index("merchant_rules_category_idx").on(t.categoryId)],
);

/** Comprovantes e notas fiscais, guardados no bucket privado "comprovantes" do Supabase Storage. */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attachments_transaction_idx").on(t.transactionId), unique("attachments_path").on(t.storagePath)],
);


// ---------------------------------------------------------------- Módulo 3: cartões e parcelas

/**
 * Compra parcelada. A compra vira UMA despesa (na data da compra, pelo valor que ainda será cobrado);
 * o plano distribui esse valor pelas faturas, para mostrar compromissos futuros.
 */
export const installmentPlans = pgTable(
  "installment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    totalCents: bigint("total_cents", { mode: "number" }).notNull(),
    installments: smallint("installments").notNull(),
    /** Fatura (mês de fechamento, AAAA-MM) da 1ª parcela. */
    firstStatement: text("first_statement").notNull(),
    /** Parcelas já pagas antes de começar a usar o app. */
    paidBefore: smallint("paid_before").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique("installment_plans_transaction").on(t.transactionId),
    index("installment_plans_account_idx").on(t.accountId),
    check("installment_plans_count", sql`${t.installments} between 2 and 48`),
    check("installment_plans_paid_before", sql`${t.paidBefore} >= 0 and ${t.paidBefore} < ${t.installments}`),
    check("installment_plans_total", sql`${t.totalCents} > 0`),
    check("installment_plans_first_statement", sql`${t.firstStatement} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

/** Preferências financeiras do usuário. */
export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id").primaryKey(),
  /** Renda líquida mensal (salário que cai na conta). Base do "% da renda comprometida". */
  netIncomeCents: bigint("net_income_cents", { mode: "number" }),
  /** Limite mensal do auxílio-saúde (reembolso de despesas médicas). */
  healthAllowanceCents: bigint("health_allowance_cents", { mode: "number" }),
  /** Meta mensal de poupança. */
  savingsGoalCents: bigint("savings_goal_cents", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});


// ---------------------------------------------------------------- Módulo 4: importação

/** Cada arquivo importado (fatura, extrato), para histórico e para desfazer se precisar. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    formato: text("formato").notNull(),
    fileName: text("file_name").notNull(),
    periodo: text("periodo"),
    importados: integer("importados").notNull().default(0),
    ignorados: integer("ignorados").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_batches_user_idx").on(t.userId, t.createdAt), index("import_batches_account_idx").on(t.accountId)],
);


// ---------------------------------------------------------------- Módulo 5: benefícios e reembolsos

/** a_enviar: falta mandar ao RH · enviado: aguardando · recebido: caiu na conta · negado: RH recusou. */
export const reimbursementStatus = pgEnum("reimbursement_status", ["a_enviar", "enviado", "recebido", "negado"]);

/** Pedido de reembolso do auxílio-saúde para uma despesa médica já lançada. */
export const reimbursements = pgTable(
  "reimbursements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    eligibleCents: bigint("eligible_cents", { mode: "number" }).notNull(),
    status: reimbursementStatus("status").notNull().default("a_enviar"),
    sentDate: date("sent_date", { mode: "string" }),
    expectedDate: date("expected_date", { mode: "string" }),
    receivedCents: bigint("received_cents", { mode: "number" }),
    receivedDate: date("received_date", { mode: "string" }),
    /** Lançamento do crédito na conta (receita marcada como reembolso). */
    creditId: uuid("credit_id").references(() => transactions.id, { onDelete: "set null" }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    unique("reimbursements_expense").on(t.expenseId),
    index("reimbursements_user_idx").on(t.userId, t.status),
    check("reimbursements_eligible", sql`${t.eligibleCents} > 0`),
    check("reimbursements_received", sql`${t.receivedCents} is null or ${t.receivedCents} >= 0`),
  ],
);

// ---------------------------------------------------------------- Módulo 6: orçamento

/** Limite mensal por categoria principal (vale para todos os meses). */
export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    limitCents: bigint("limit_cents", { mode: "number" }).notNull(),
    ...timestamps,
  },
  (t) => [unique("budgets_user_category").on(t.userId, t.categoryId), check("budgets_limit", sql`${t.limitCents} > 0`)],
);

export type Reimbursement = typeof reimbursements.$inferSelect;
export type ReimbursementStatus = (typeof reimbursementStatus.enumValues)[number];
export type Budget = typeof budgets.$inferSelect;

export type Institution = typeof institutions.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type AccountType = (typeof accountType.enumValues)[number];
export type InstitutionKind = (typeof institutionKind.enumValues)[number];
export type CategoryKind = (typeof categoryKind.enumValues)[number];
export type Transaction = typeof transactions.$inferSelect;
export type TransactionKind = (typeof transactionKind.enumValues)[number];
export type PaymentMethod = (typeof paymentMethod.enumValues)[number];
export type Attachment = typeof attachments.$inferSelect;
export type InstallmentPlan = typeof installmentPlans.$inferSelect;
