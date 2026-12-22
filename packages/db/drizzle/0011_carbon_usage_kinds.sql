CREATE TYPE "public"."carbon_category" AS ENUM('compute', 'storage', 'network', 'ai', 'suite', 'reported');--> statement-breakpoint
ALTER TABLE "carbon_factors" ALTER COLUMN "metric" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "carbon_usage" ALTER COLUMN "metric" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."carbon_metric";--> statement-breakpoint
CREATE TYPE "public"."carbon_metric" AS ENUM('vcpu_hour', 'ram_gb_hour', 'storage_gb_hour', 'llm_input_token', 'llm_cached_token', 'llm_output_token', 'co2_g', 'instance_hour', 'load_balancer_hour', 'network_gb', 'drive_gb_hour');--> statement-breakpoint
ALTER TABLE "carbon_factors" ALTER COLUMN "metric" SET DATA TYPE "public"."carbon_metric" USING "metric"::"public"."carbon_metric";--> statement-breakpoint
ALTER TABLE "carbon_usage" ALTER COLUMN "metric" SET DATA TYPE "public"."carbon_metric" USING "metric"::"public"."carbon_metric";--> statement-breakpoint
CREATE TABLE "carbon_counters" (
	"name" text PRIMARY KEY NOT NULL,
	"value" double precision NOT NULL
);
--> statement-breakpoint
ALTER TABLE "carbon_actions" ALTER COLUMN "source" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "carbon_factors" ALTER COLUMN "source" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "carbon_invoices" ALTER COLUMN "source" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "carbon_usage" ALTER COLUMN "source" SET DATA TYPE text;--> statement-breakpoint
UPDATE "carbon_actions" SET "source" = 'infomaniak' WHERE "source" = 'infomaniak_ai';--> statement-breakpoint
UPDATE "carbon_factors" SET "source" = 'infomaniak' WHERE "source" = 'infomaniak_ai';--> statement-breakpoint
UPDATE "carbon_invoices" SET "source" = 'infomaniak' WHERE "source" = 'infomaniak_ai';--> statement-breakpoint
UPDATE "carbon_usage" SET "source" = 'infomaniak' WHERE "source" = 'infomaniak_ai';--> statement-breakpoint
DROP TYPE "public"."carbon_source";--> statement-breakpoint
CREATE TYPE "public"."carbon_source" AS ENUM('infomaniak', 'exoscale', 'ovh', 'hetzner', 'bunny', 'anthropic');--> statement-breakpoint
ALTER TABLE "carbon_actions" ALTER COLUMN "source" SET DATA TYPE "public"."carbon_source" USING "source"::"public"."carbon_source";--> statement-breakpoint
ALTER TABLE "carbon_factors" ALTER COLUMN "source" SET DATA TYPE "public"."carbon_source" USING "source"::"public"."carbon_source";--> statement-breakpoint
ALTER TABLE "carbon_invoices" ALTER COLUMN "source" SET DATA TYPE "public"."carbon_source" USING "source"::"public"."carbon_source";--> statement-breakpoint
ALTER TABLE "carbon_usage" ALTER COLUMN "source" SET DATA TYPE "public"."carbon_source" USING "source"::"public"."carbon_source";--> statement-breakpoint
ALTER TABLE "carbon_invoices" ADD COLUMN "category" "carbon_category" DEFAULT 'reported' NOT NULL;
--> statement-breakpoint
INSERT INTO "carbon_factors" ("source", "metric", "grams", "valid_from", "reference") VALUES
	(NULL, 'network_gb', 35.6, '2020-01-01', 'Sustainable Web Design v4, network: 0.072 kWh per GB at 494 g per kWh'),
	(NULL, 'load_balancer_hour', 1.6, '2020-01-01', 'Provisional, counted as an instance with 2 vCPU and 4 GB'),
	(NULL, 'drive_gb_hour', 2.85, '2020-01-01', 'Provisional, same as object storage (25 kg per TB and per year)');
--> statement-breakpoint
UPDATE "carbon_actions" SET
	"title_fr" = 'Nos données sont uniquement dans les zones suisses, alimentées à 100 % en énergie renouvelable (hydraulique)',
	"title_en" = 'Our data is only in the Swiss zones, powered by 100% renewable energy (hydro)'
WHERE "source" = 'exoscale' AND "kind" = 'renewable';
