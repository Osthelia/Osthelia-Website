ALTER TABLE "user" ADD COLUMN "display_username" text;--> statement-breakpoint
-- The username plugin looks usernames up lowercased and keeps the username as typed in `display_username`.
UPDATE "user" SET "display_username" = "username", "username" = lower("username") WHERE "username" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_username_idx" ON "user" USING btree ("username");
