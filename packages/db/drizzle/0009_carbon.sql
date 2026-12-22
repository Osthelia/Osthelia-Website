CREATE TYPE "public"."carbon_metric" AS ENUM('vcpu_hour', 'ram_gb_hour', 'storage_gb_hour', 'llm_input_token', 'llm_cached_token', 'llm_output_token', 'co2_g');--> statement-breakpoint
CREATE TYPE "public"."carbon_source" AS ENUM('infomaniak', 'exoscale', 'ovh', 'hetzner', 'anthropic', 'infomaniak_ai');--> statement-breakpoint
CREATE TABLE "carbon_collectors" (
	"name" text PRIMARY KEY NOT NULL,
	"covered_until" timestamp with time zone,
	"last_run_at" timestamp with time zone NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "carbon_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "carbon_source",
	"metric" "carbon_metric" NOT NULL,
	"grams" double precision NOT NULL,
	"valid_from" date NOT NULL,
	"reference" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carbon_factors_unique" UNIQUE NULLS NOT DISTINCT("source","metric","valid_from")
);
--> statement-breakpoint
CREATE TABLE "carbon_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "carbon_source" NOT NULL,
	"label" text NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"kilograms" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "carbon_usage" (
	"source" "carbon_source" NOT NULL,
	"metric" "carbon_metric" NOT NULL,
	"resource_key" text NOT NULL,
	"label" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"quantity" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "carbon_usage_source_metric_resource_key_period_start_pk" PRIMARY KEY("source","metric","resource_key","period_start")
);
--> statement-breakpoint
CREATE INDEX "carbon_usage_period_idx" ON "carbon_usage" USING btree ("period_start");
--> statement-breakpoint
INSERT INTO "carbon_factors" ("source", "metric", "grams", "valid_from", "reference") VALUES
	(NULL, 'vcpu_hour', 0.6, '2020-01-01', 'Provisional estimate, replace with a provider figure'),
	(NULL, 'ram_gb_hour', 0.1, '2020-01-01', 'Provisional estimate, replace with a provider figure'),
	(NULL, 'storage_gb_hour', 2.85, '2020-01-01', 'Provisional, 25 kg per TB and per year (digitaldecarb.org)'),
	(NULL, 'llm_input_token', 156, '2020-01-01', 'Provisional, 390 Wh per million tokens (community estimate) at 400 g per kWh'),
	(NULL, 'llm_cached_token', 15.6, '2020-01-01', 'Provisional, 39 Wh per million tokens (community estimate) at 400 g per kWh'),
	(NULL, 'llm_output_token', 780, '2020-01-01', 'Provisional, 1950 Wh per million tokens (community estimate) at 400 g per kWh'),
	('infomaniak_ai', 'llm_input_token', 4.59, '2020-01-01', 'Energy only, 390 Wh per million tokens (community estimate) at 11.77 g per kWh (Infomaniak FAQ 1160)'),
	('infomaniak_ai', 'llm_cached_token', 0.459, '2020-01-01', 'Energy only, 39 Wh per million tokens (community estimate) at 11.77 g per kWh (Infomaniak FAQ 1160)'),
	('infomaniak_ai', 'llm_output_token', 22.95, '2020-01-01', 'Energy only, 1950 Wh per million tokens (community estimate) at 11.77 g per kWh (Infomaniak FAQ 1160)');
