CREATE TYPE "public"."donor_type" AS ENUM('individual', 'company');--> statement-breakpoint
CREATE TYPE "public"."finance_project" AS ENUM('association', 'gc-stats', 'gc-scouting', 'playora');--> statement-breakpoint
CREATE TYPE "public"."party_kind" AS ENUM('provider', 'donor');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('card', 'transfer', 'direct_debit', 'cash', 'cheque', 'paypal', 'other');--> statement-breakpoint
CREATE TYPE "public"."reimbursement_status" AS ENUM('none', 'pending', 'reimbursed');--> statement-breakpoint
CREATE TABLE "parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "party_kind" NOT NULL,
	"name" text NOT NULL,
	"donor_type" "donor_type",
	"website" text,
	"email" text,
	"address" text,
	"tax_id" text,
	"show_name_publicly" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "party_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "counterparty_name" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "payment_method" "payment_method";--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "project" "finance_project";--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "document_number" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "document_date" date;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "vat_cents" integer;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "original_currency" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "original_amount_cents" integer;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "advanced_by" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "reimbursement_status" "reimbursement_status" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "tax_receipt_number" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_file_id" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_public_file_id" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_name" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_mime" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_public_mime" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "receipt_hash" text;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_tax_receipt_number_unique" UNIQUE("tax_receipt_number");