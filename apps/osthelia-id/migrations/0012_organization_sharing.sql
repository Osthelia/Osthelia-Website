CREATE TABLE "organization_claim" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"site_id" text,
	"proof_url" text NOT NULL,
	"message" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_member_role" (
	"member_id" text NOT NULL,
	"role_id" text NOT NULL,
	CONSTRAINT "organization_member_role_member_id_role_id_pk" PRIMARY KEY("member_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "organization_role" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_site" (
	"organization_id" text NOT NULL,
	"site_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_site_organization_id_site_id_pk" PRIMARY KEY("organization_id","site_id")
);
--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "logo_light" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "legacy_id" text;--> statement-breakpoint
ALTER TABLE "organization_claim" ADD CONSTRAINT "organization_claim_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_claim" ADD CONSTRAINT "organization_claim_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_claim" ADD CONSTRAINT "organization_claim_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_claim" ADD CONSTRAINT "organization_claim_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_member_role" ADD CONSTRAINT "organization_member_role_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_member_role" ADD CONSTRAINT "organization_member_role_role_id_organization_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."organization_role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_role" ADD CONSTRAINT "organization_role_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_site" ADD CONSTRAINT "organization_site_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_claim_pending_idx" ON "organization_claim" USING btree ("organization_id","user_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "organization_claim_status_created_at_idx" ON "organization_claim" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "organization_member_role_role_id_idx" ON "organization_member_role" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_role_name_idx" ON "organization_role" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE INDEX "organization_site_site_id_idx" ON "organization_site" USING btree ("site_id");--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_legacy_id_unique" UNIQUE("legacy_id");--> statement-breakpoint
DROP SEQUENCE "public"."organization_id_seq";--> statement-breakpoint
-- Numbered organizations get a UUID and keep their number in `legacy_id`, which sites use to find their own copy.
ALTER TABLE "member" DROP CONSTRAINT "member_organization_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "invitation" DROP CONSTRAINT "invitation_organization_id_organization_id_fk";--> statement-breakpoint
UPDATE "organization" SET "legacy_id" = "id", "id" = gen_random_uuid()::text WHERE "id" ~ '^[0-9]+$';--> statement-breakpoint
UPDATE "member" AS m SET "organization_id" = o."id" FROM "organization" AS o WHERE o."legacy_id" = m."organization_id";--> statement-breakpoint
UPDATE "invitation" AS i SET "organization_id" = o."id" FROM "organization" AS o WHERE o."legacy_id" = i."organization_id";--> statement-breakpoint
UPDATE "session" SET "active_organization_id" = NULL WHERE "active_organization_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Every organization that exists so far is on GC Stats.
INSERT INTO "organization_site" ("organization_id", "site_id") SELECT o."id", s."id" FROM "organization" AS o CROSS JOIN "site" AS s WHERE s."slug" = 'gc-stats';
