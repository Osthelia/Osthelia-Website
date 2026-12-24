-- Imported organizations stored their social links as `{ platform: handle }`, the server expects a list.
UPDATE "organization" SET "socials" = (
	SELECT coalesce(jsonb_agg(jsonb_build_object('platform', e.key, 'handle', btrim(e.value #>> '{}'))), '[]'::jsonb)
	FROM jsonb_each("organization"."socials") AS e
	WHERE jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') <> ''
) WHERE jsonb_typeof("socials") = 'object';
