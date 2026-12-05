ALTER TABLE "finance_entries" ADD COLUMN "piece_year" integer;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "piece_seq" integer;--> statement-breakpoint
-- Existing entries get their piece number in chronological order, per year.
UPDATE "finance_entries" AS e SET "piece_year" = s.y, "piece_seq" = s.n
FROM (
	SELECT "id", EXTRACT(YEAR FROM "date")::int AS y,
		row_number() OVER (PARTITION BY EXTRACT(YEAR FROM "date") ORDER BY "date", "created_at", "id") AS n
	FROM "finance_entries"
) AS s
WHERE e."id" = s."id";--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_piece_unique" UNIQUE("piece_year","piece_seq");