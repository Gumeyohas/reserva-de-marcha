CREATE TYPE "public"."certainty" AS ENUM('certa', 'provavel', 'incerta');--> statement-breakpoint
CREATE TYPE "public"."expense_class" AS ENUM('obrigatorio', 'essencial', 'discricionario', 'assinatura');--> statement-breakpoint
CREATE TYPE "public"."flow_kind" AS ENUM('despesa', 'receita');--> statement-breakpoint
CREATE TYPE "public"."planned_status" AS ENUM('previsto', 'confirmado', 'realizado', 'cancelado');--> statement-breakpoint
CREATE TYPE "public"."reserve_kind" AS ENUM('emergencia', 'planejada');--> statement-breakpoint
CREATE TYPE "public"."sale_status" AS ENUM('a_receber', 'recebida', 'cancelada');--> statement-breakpoint
CREATE TABLE "asset_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"description" text NOT NULL,
	"original_cents" bigint,
	"sale_cents" bigint NOT NULL,
	"expected_date" date,
	"status" "sale_status" DEFAULT 'a_receber' NOT NULL,
	"received_date" date,
	"plan_id" uuid,
	"bucket_id" uuid,
	"credit_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_sales_amount" CHECK ("asset_sales"."sale_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "commitments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"description" text NOT NULL,
	"kind" "flow_kind" DEFAULT 'despesa' NOT NULL,
	"amount_cents" bigint NOT NULL,
	"account_id" uuid NOT NULL,
	"category_id" uuid,
	"day_of_month" smallint NOT NULL,
	"business_day" boolean DEFAULT false NOT NULL,
	"start_month" text NOT NULL,
	"end_month" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commitments_amount" CHECK ("commitments"."amount_cents" > 0),
	CONSTRAINT "commitments_day" CHECK ("commitments"."day_of_month" between 1 and 31)
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"budget_cents" bigint,
	"notes" text,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planned_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"description" text NOT NULL,
	"kind" "flow_kind" DEFAULT 'despesa' NOT NULL,
	"amount_cents" bigint,
	"date" date NOT NULL,
	"account_id" uuid,
	"installments" smallint DEFAULT 1 NOT NULL,
	"certainty" "certainty" DEFAULT 'certa' NOT NULL,
	"status" "planned_status" DEFAULT 'previsto' NOT NULL,
	"event_id" uuid,
	"paid_by" text,
	"to_reserve" boolean DEFAULT false NOT NULL,
	"category_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planned_items_amount" CHECK ("planned_items"."amount_cents" is null or "planned_items"."amount_cents" > 0),
	CONSTRAINT "planned_items_installments" CHECK ("planned_items"."installments" between 1 and 48)
);
--> statement-breakpoint
CREATE TABLE "reserve_buckets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "reserve_kind" DEFAULT 'emergencia' NOT NULL,
	"target_cents" bigint,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reserve_buckets_user_name" UNIQUE("user_id","name")
);
--> statement-breakpoint
CREATE TABLE "reserve_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"bucket_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reserve_moves_amount" CHECK ("reserve_moves"."amount_cents" <> 0)
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "expense_class" "expense_class";--> statement-breakpoint
ALTER TABLE "installment_plans" ADD COLUMN "settled_statement" text;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD COLUMN "settled_discount_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "extraordinary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "free_spending_cents" bigint;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "free_spending_card_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_sales" ADD CONSTRAINT "asset_sales_plan_id_installment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."installment_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_sales" ADD CONSTRAINT "asset_sales_bucket_id_reserve_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."reserve_buckets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_sales" ADD CONSTRAINT "asset_sales_credit_id_transactions_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commitments" ADD CONSTRAINT "commitments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commitments" ADD CONSTRAINT "commitments_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_items" ADD CONSTRAINT "planned_items_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_items" ADD CONSTRAINT "planned_items_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_items" ADD CONSTRAINT "planned_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reserve_moves" ADD CONSTRAINT "reserve_moves_bucket_id_reserve_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."reserve_buckets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_sales_user_idx" ON "asset_sales" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "asset_sales_plan_idx" ON "asset_sales" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "asset_sales_bucket_idx" ON "asset_sales" USING btree ("bucket_id");--> statement-breakpoint
CREATE INDEX "asset_sales_credit_idx" ON "asset_sales" USING btree ("credit_id");--> statement-breakpoint
CREATE INDEX "commitments_user_idx" ON "commitments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "commitments_account_idx" ON "commitments" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "commitments_category_idx" ON "commitments" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "events_user_idx" ON "events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "planned_items_user_idx" ON "planned_items" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "planned_items_event_idx" ON "planned_items" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "planned_items_account_idx" ON "planned_items" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "planned_items_category_idx" ON "planned_items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "reserve_moves_bucket_idx" ON "reserve_moves" USING btree ("bucket_id");--> statement-breakpoint
CREATE INDEX "reserve_moves_user_idx" ON "reserve_moves" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "budgets_category_idx" ON "budgets" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "reimbursements_credit_idx" ON "reimbursements" USING btree ("credit_id");