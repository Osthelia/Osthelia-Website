ALTER TABLE "news" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "excerpt" text;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "content" text;--> statement-breakpoint
UPDATE "news" SET "title" = COALESCE("translations"->'en'->>'title', "translations"->'fr'->>'title', ''), "excerpt" = COALESCE("translations"->'en'->>'excerpt', "translations"->'fr'->>'excerpt', ''), "content" = COALESCE("translations"->'en'->>'content', "translations"->'fr'->>'content', '');--> statement-breakpoint
ALTER TABLE "news" ALTER COLUMN "title" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ALTER COLUMN "excerpt" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ALTER COLUMN "content" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "news" DROP COLUMN "translations";
