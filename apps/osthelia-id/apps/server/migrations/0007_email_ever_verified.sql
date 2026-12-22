ALTER TABLE "user" ADD COLUMN "email_ever_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "user" SET "email_ever_verified" = "email_verified";
