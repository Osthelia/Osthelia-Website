CREATE TABLE "visit_hashes" (
	"day" date NOT NULL,
	"hash" text NOT NULL,
	"bot" boolean NOT NULL,
	CONSTRAINT "visit_hashes_day_hash_pk" PRIMARY KEY("day","hash")
);
--> statement-breakpoint
ALTER TABLE "carbon_visits" ADD COLUMN "bots" integer DEFAULT 0 NOT NULL;