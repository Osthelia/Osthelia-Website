CREATE TYPE "public"."team_role" AS ENUM('president', 'coPresident', 'leadTech', 'leadCommunication', 'leadGraphicDesign', 'leadValorant', 'leadLol', 'developer', 'communityManager', 'graphicDesign', 'valorantEditor', 'lolEditor');--> statement-breakpoint
CREATE TABLE "team_members" (
	"user_id" text PRIMARY KEY NOT NULL,
	"roles" "team_role"[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
