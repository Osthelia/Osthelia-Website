CREATE TABLE "oauth_client_group" (
	"client_id" text NOT NULL,
	"group_id" text NOT NULL,
	CONSTRAINT "oauth_client_group_client_id_group_id_pk" PRIMARY KEY("client_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "oauth_client" ADD COLUMN "open_to_all" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Clients that already exist stay open to every account.
UPDATE "oauth_client" SET "open_to_all" = true WHERE "internal" IS NOT TRUE;--> statement-breakpoint
ALTER TABLE "oauth_client_group" ADD CONSTRAINT "oauth_client_group_client_id_oauth_client_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_client"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_client_group" ADD CONSTRAINT "oauth_client_group_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_client_group_group_id_idx" ON "oauth_client_group" USING btree ("group_id");