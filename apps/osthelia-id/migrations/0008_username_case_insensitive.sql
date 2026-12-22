-- Usernames that only differ in case must be renamed by hand before this migration can run.
DO $$
DECLARE
	duplicates text;
BEGIN
	SELECT string_agg(usernames, '; ') INTO duplicates FROM (
		SELECT string_agg(quote_literal("username"), ', ' ORDER BY "username" COLLATE "C") AS usernames
		FROM "user"
		WHERE "username" IS NOT NULL
		GROUP BY lower("username")
		HAVING count(*) > 1
	) AS groups;
	IF duplicates IS NOT NULL THEN
		RAISE EXCEPTION 'Usernames that differ only in case: %', duplicates
			USING HINT = 'Rename all but one username in each group, then run the migrations again.';
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_username_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "user_username_lower_idx" ON "user" USING btree (lower("username"));
