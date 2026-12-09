CREATE TYPE "public"."news_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TYPE "public"."news_visibility" AS ENUM('public', 'unlisted');--> statement-breakpoint
CREATE TABLE "news" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"status" "news_status" DEFAULT 'draft' NOT NULL,
	"visibility" "news_visibility" DEFAULT 'public' NOT NULL,
	"show_on_home" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"translations" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "news_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE INDEX "news_listing_idx" ON "news" USING btree ("status","visibility","published_at");