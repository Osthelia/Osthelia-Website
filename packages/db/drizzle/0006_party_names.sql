ALTER TABLE "parties" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "last_name" text;--> statement-breakpoint
ALTER TABLE "parties" ADD COLUMN "nickname" text;--> statement-breakpoint
UPDATE "parties" SET "first_name" = split_part("name", ' ', 1), "last_name" = NULLIF(btrim(substr("name", length(split_part("name", ' ', 1)) + 1)), '') WHERE "kind" = 'donor' AND "donor_type" = 'individual';--> statement-breakpoint
UPDATE "parties" SET "last_name" = "first_name" WHERE "kind" = 'donor' AND "donor_type" = 'individual' AND "last_name" IS NULL;
