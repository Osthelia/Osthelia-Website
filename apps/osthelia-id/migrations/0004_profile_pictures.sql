ALTER TABLE "account" ADD COLUMN IF NOT EXISTS "provider_image" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "image_account_id" text;
