CREATE TABLE "piece_counters" (
	"year" integer PRIMARY KEY NOT NULL,
	"last_seq" integer NOT NULL
);
--> statement-breakpoint
-- Counters start at the highest number already given, per year.
INSERT INTO "piece_counters" ("year", "last_seq") SELECT "piece_year", max("piece_seq") FROM "finance_entries" WHERE "piece_year" IS NOT NULL GROUP BY "piece_year";
