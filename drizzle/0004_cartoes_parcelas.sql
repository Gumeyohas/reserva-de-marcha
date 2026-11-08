CREATE TABLE "installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"total_cents" bigint NOT NULL,
	"installments" smallint NOT NULL,
	"first_statement" text NOT NULL,
	"paid_before" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installment_plans_transaction" UNIQUE("transaction_id"),
	CONSTRAINT "installment_plans_count" CHECK ("installment_plans"."installments" between 2 and 48),
	CONSTRAINT "installment_plans_paid_before" CHECK ("installment_plans"."paid_before" >= 0 and "installment_plans"."paid_before" < "installment_plans"."installments"),
	CONSTRAINT "installment_plans_total" CHECK ("installment_plans"."total_cents" > 0),
	CONSTRAINT "installment_plans_first_statement" CHECK ("installment_plans"."first_statement" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"net_income_cents" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "installment_plans_account_idx" ON "installment_plans" USING btree ("account_id");