CREATE TABLE "gcs_import" (
	"kind" text NOT NULL,
	"source_id" text NOT NULL,
	"notified_at" timestamp with time zone,
	CONSTRAINT "gcs_import_kind_source_id_pk" PRIMARY KEY("kind","source_id")
);
--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "provider_scope" text;