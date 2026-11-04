CREATE TYPE "public"."account_type" AS ENUM('corrente', 'poupanca', 'dinheiro', 'cartao_credito', 'vale_refeicao', 'vale_transporte', 'auxilio_saude', 'investimento');--> statement-breakpoint
CREATE TYPE "public"."category_kind" AS ENUM('despesa', 'receita', 'investimento');--> statement-breakpoint
CREATE TYPE "public"."institution_kind" AS ENUM('banco', 'beneficio', 'corretora', 'outro');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"institution_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "account_type" NOT NULL,
	"opening_balance_cents" bigint DEFAULT 0 NOT NULL,
	"opening_date" date,
	"credit_limit_cents" bigint,
	"closing_day" smallint,
	"due_day" smallint,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_user_name" UNIQUE("user_id","name"),
	CONSTRAINT "accounts_closing_day" CHECK ("accounts"."closing_day" is null or "accounts"."closing_day" between 1 and 31),
	CONSTRAINT "accounts_due_day" CHECK ("accounts"."due_day" is null or "accounts"."due_day" between 1 and 31),
	CONSTRAINT "accounts_card_fields" CHECK ("accounts"."type" = 'cartao_credito' or ("accounts"."credit_limit_cents" is null and "accounts"."closing_day" is null and "accounts"."due_day" is null)),
	CONSTRAINT "accounts_limit_positive" CHECK ("accounts"."credit_limit_cents" is null or "accounts"."credit_limit_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"details" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"kind" "category_kind" DEFAULT 'despesa' NOT NULL,
	"essential" boolean DEFAULT false NOT NULL,
	"color" text DEFAULT '#5A6470' NOT NULL,
	"icon" text DEFAULT 'tag' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"system" boolean DEFAULT false NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_user_parent_name" UNIQUE NULLS NOT DISTINCT("user_id","parent_id","name")
);
--> statement-breakpoint
CREATE TABLE "institutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "institution_kind" DEFAULT 'banco' NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institutions_user_name" UNIQUE("user_id","name")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_user_at_idx" ON "audit_log" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "categories_user_idx" ON "categories" USING btree ("user_id");