CREATE TYPE "public"."reimbursement_status" AS ENUM('a_enviar', 'enviado', 'recebido', 'negado');--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"limit_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_user_category" UNIQUE("user_id","category_id"),
	CONSTRAINT "budgets_limit" CHECK ("budgets"."limit_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "reimbursements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"expense_id" uuid NOT NULL,
	"eligible_cents" bigint NOT NULL,
	"status" "reimbursement_status" DEFAULT 'a_enviar' NOT NULL,
	"sent_date" date,
	"expected_date" date,
	"received_cents" bigint,
	"received_date" date,
	"credit_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reimbursements_expense" UNIQUE("expense_id"),
	CONSTRAINT "reimbursements_eligible" CHECK ("reimbursements"."eligible_cents" > 0),
	CONSTRAINT "reimbursements_received" CHECK ("reimbursements"."received_cents" is null or "reimbursements"."received_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "reimburses_id" uuid;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "health_allowance_cents" bigint;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "savings_goal_cents" bigint;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_expense_id_transactions_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_credit_id_transactions_id_fk" FOREIGN KEY ("credit_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reimbursements_user_idx" ON "reimbursements" USING btree ("user_id","status");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_reimburses_id_transactions_id_fk" FOREIGN KEY ("reimburses_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_reimburses_idx" ON "transactions" USING btree ("reimburses_id");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_reimburses_shape" CHECK ("transactions"."reimburses_id" is null or "transactions"."kind" = 'receita');