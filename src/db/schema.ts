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

export const expenseClass = pgEnum("expense_class", ["obrigatorio", "essencial", "discricionario", "assinatura"]);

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
    /** Nome do cartão na Carteira do iPhone (liga as compras do Apple Pay a esta conta). */
    walletName: text("wallet_name"),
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
    /** Classe da despesa: obrigatório, essencial, discricionário ou assinatura cancelável. */
    expenseClass: expenseClass("expense_class"),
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
    /** Receita extraordinária (venda de bem, 13º): não conta como renda do mês. */
    extraordinary: boolean("extraordinary").notNull().default(false),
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
    /** Antecipação: fatura (fechamento) em que as parcelas restantes foram quitadas de uma vez. */
    settledStatement: text("settled_statement"),
    /** Desconto obtido na antecipação. */
    settledDiscountCents: bigint("settled_discount_cents", { mode: "number" }).notNull().default(0),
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
  /** Verba fixa de gastos livres por fatura (o que dá para gastar no cartão até a fatura fechar). */
  freeSpendingCents: bigint("free_spending_cents", { mode: "number" }),
  /** Cartão onde os gastos livres costumam cair (a verba é projetada nele). */
  freeSpendingCardId: uuid("free_spending_card_id"),
  /** Chave do Atalho do Apple Pay: só o hash fica guardado; a chave aparece uma vez na tela. */
  captureTokenHash: text("capture_token_hash"),
  /** Últimos caracteres da chave, para reconhecer qual está em uso. */
  captureTokenHint: text("capture_token_hint"),
  /** Resumo diário com notificação (padrão ligado). */
  dailyBrief: boolean("daily_brief").notNull().default(true),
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
    index("reimbursements_credit_idx").on(t.creditId),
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
  (t) => [unique("budgets_user_category").on(t.userId, t.categoryId), index("budgets_category_idx").on(t.categoryId), check("budgets_limit", sql`${t.limitCents} > 0`)],
);

// ---------------------------------------------------------------- v0.9: planejamento

export const flowKind = pgEnum("flow_kind", ["despesa", "receita"]);
export const certainty = pgEnum("certainty", ["certa", "provavel", "incerta"]);
export const plannedStatus = pgEnum("planned_status", ["previsto", "confirmado", "realizado", "cancelado"]);
export const reserveKind = pgEnum("reserve_kind", ["emergencia", "planejada"]);
export const saleStatus = pgEnum("sale_status", ["a_receber", "recebida", "cancelada"]);

/** Compromissos que se repetem todo mês (aluguel, gasolina, assinaturas, academia). */
export const commitmentsTable = pgTable(
  "commitments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    description: text("description").notNull(),
    kind: flowKind("kind").notNull().default("despesa"),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Conta de onde sai (ou cartão onde é cobrado). */
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** Dia do mês (1–31) ou, com businessDay, o N-ésimo dia útil. */
    dayOfMonth: smallint("day_of_month").notNull(),
    businessDay: boolean("business_day").notNull().default(false),
    /** Primeiro e último mês (AAAA-MM) em que acontece. */
    startMonth: text("start_month").notNull(),
    endMonth: text("end_month"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("commitments_user_idx").on(t.userId),
    index("commitments_account_idx").on(t.accountId),
    index("commitments_category_idx").on(t.categoryId),
    check("commitments_amount", sql`${t.amountCents} > 0`),
    check("commitments_day", sql`${t.dayOfMonth} between 1 and 31`),
  ],
);

/** Viagens, festas, Carnaval: orçamento próprio e itens previstos. */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    budgetCents: bigint("budget_cents", { mode: "number" }),
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("events_user_idx").on(t.userId)],
);

/** Entradas e saídas previstas uma vez (13º, venda, itens de um evento). Valor nulo = ainda desconhecido. */
export const plannedItems = pgTable(
  "planned_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    description: text("description").notNull(),
    kind: flowKind("kind").notNull().default("despesa"),
    amountCents: bigint("amount_cents", { mode: "number" }),
    /** Quando o dinheiro sai ou entra (no cartão: a data da compra). */
    date: date("date", { mode: "string" }).notNull(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    installments: smallint("installments").notNull().default(1),
    certainty: certainty("certainty").notNull().default("certa"),
    status: plannedStatus("status").notNull().default("previsto"),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    /** Pago por outra pessoa (ex.: a namorada): aparece no evento, fora do seu orçamento. */
    paidBy: text("paid_by"),
    /** Receita extraordinária que vai direto para a reserva. */
    toReserve: boolean("to_reserve").notNull().default(false),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("planned_items_user_idx").on(t.userId, t.date),
    index("planned_items_event_idx").on(t.eventId),
    index("planned_items_account_idx").on(t.accountId),
    index("planned_items_category_idx").on(t.categoryId),
    check("planned_items_amount", sql`${t.amountCents} is null or ${t.amountCents} > 0`),
    check("planned_items_installments", sql`${t.installments} between 1 and 48`),
  ],
);

/** Reservas: uma classificação do dinheiro que já existe nas contas livres (não aumenta o patrimônio). */
export const reserveBuckets = pgTable(
  "reserve_buckets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    kind: reserveKind("kind").notNull().default("emergencia"),
    targetCents: bigint("target_cents", { mode: "number" }),
    archived: boolean("archived").notNull().default(false),
    ...timestamps,
  },
  (t) => [unique("reserve_buckets_user_name").on(t.userId, t.name)],
);

/** Guardar (+) ou usar (−) a reserva, sempre com motivo. */
export const reserveMoves = pgTable(
  "reserve_moves",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    bucketId: uuid("bucket_id")
      .notNull()
      .references(() => reserveBuckets.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    ...timestamps,
  },
  (t) => [index("reserve_moves_bucket_idx").on(t.bucketId), index("reserve_moves_user_idx").on(t.userId), check("reserve_moves_amount", sql`${t.amountCents} <> 0`)],
);

/** Venda de um bem (ex.: relógio): não apaga a dívida da compra original. */
export const assetSales = pgTable(
  "asset_sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    description: text("description").notNull(),
    originalCents: bigint("original_cents", { mode: "number" }),
    saleCents: bigint("sale_cents", { mode: "number" }).notNull(),
    expectedDate: date("expected_date", { mode: "string" }),
    status: saleStatus("status").notNull().default("a_receber"),
    receivedDate: date("received_date", { mode: "string" }),
    planId: uuid("plan_id").references(() => installmentPlans.id, { onDelete: "set null" }),
    bucketId: uuid("bucket_id").references(() => reserveBuckets.id, { onDelete: "set null" }),
    creditId: uuid("credit_id").references(() => transactions.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("asset_sales_user_idx").on(t.userId),
    index("asset_sales_plan_idx").on(t.planId),
    index("asset_sales_bucket_idx").on(t.bucketId),
    index("asset_sales_credit_idx").on(t.creditId),
    check("asset_sales_amount", sql`${t.saleCents} > 0`),
  ],
);

export type Commitment = typeof commitmentsTable.$inferSelect;
export type PlannedItem = typeof plannedItems.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type ReserveBucket = typeof reserveBuckets.$inferSelect;
export type AssetSale = typeof assetSales.$inferSelect;
export type ExpenseClass = (typeof expenseClass.enumValues)[number];
export type Certainty = (typeof certainty.enumValues)[number];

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

// ---------------------------------------------------------------- v0.10: notificações e resumo diário

/** Aparelhos inscritos para receber notificações (Web Push). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** Descrição do aparelho (navegador e sistema), para a lista em Ajustes. */
    device: text("device"),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

/** Resumo do dia: gerado pela manhã, mostrado no Início e enviado como notificação. */
export const dailyBriefs = pgTable(
  "daily_briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    title: text("title").notNull(),
    /** Itens do resumo: { tipo, texto, tom, href }. */
    items: jsonb("items").notNull(),
    sentCount: integer("sent_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("daily_briefs_user_date").on(t.userId, t.date)],
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type DailyBrief = typeof dailyBriefs.$inferSelect;
