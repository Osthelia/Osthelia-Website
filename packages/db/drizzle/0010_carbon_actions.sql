CREATE TYPE "public"."carbon_action_kind" AS ENUM('offset', 'renewable', 'heat', 'other');--> statement-breakpoint
ALTER TYPE "public"."carbon_metric" ADD VALUE 'instance_hour';--> statement-breakpoint
CREATE TABLE "carbon_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "carbon_source" NOT NULL,
	"kind" "carbon_action_kind" NOT NULL,
	"percent" double precision,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"title_fr" text NOT NULL,
	"title_en" text NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
INSERT INTO "carbon_actions" ("source", "kind", "percent", "valid_from", "title_fr", "title_en", "url") VALUES
	('infomaniak', 'offset', 200, '2017-01-01', 'Compense 200 % des émissions de ses activités (réserve forestière dans le Jura, certifiée myclimate)', 'Offsets 200% of the emissions of its activities (forest reserve in the Jura, certified by myclimate)', 'https://news.infomaniak.com/en/infomaniak-offsets-twice-as-many-co-emissions/'),
	('infomaniak', 'renewable', NULL, '2017-01-01', 'Utilise exclusivement de l''électricité renouvelable certifiée', 'Uses certified renewable electricity only', 'https://news.infomaniak.com/en/infomaniak-offsets-twice-as-many-co-emissions/'),
	('exoscale', 'renewable', NULL, '2026-01-01', 'Environ 90 % d''électricité renouvelable, 100 % en Suisse et en Allemagne', 'Around 90% renewable electricity, 100% in Switzerland and Germany', 'https://www.exoscale.com/sustainability/'),
	('hetzner', 'renewable', NULL, '2026-01-01', 'Électricité 100 % renouvelable en Allemagne et en Finlande', '100% renewable electricity in Germany and Finland', 'https://www.hetzner.com/blog/emas-pue-how-hetzner-puts-sustainability-into-practice/'),
	('hetzner', 'heat', NULL, '2026-01-01', 'Chaleur des serveurs réutilisée pour chauffer ses bureaux et ateliers', 'Server heat reused to warm its offices and production areas', 'https://www.hetzner.com/blog/emas-pue-how-hetzner-puts-sustainability-into-practice/');
