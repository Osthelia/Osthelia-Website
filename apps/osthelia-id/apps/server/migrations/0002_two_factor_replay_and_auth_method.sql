ALTER TABLE "session" ADD COLUMN "auth_method" text;--> statement-breakpoint
ALTER TABLE "two_factor" ADD COLUMN "last_totp_step" integer;