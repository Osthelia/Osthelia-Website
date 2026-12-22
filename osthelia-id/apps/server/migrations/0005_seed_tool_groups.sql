INSERT INTO "group" ("id", "slug", "description") VALUES
	(gen_random_uuid()::text, 'tools:grafana', 'Grafana'),
	(gen_random_uuid()::text, 'tools:grafana-admin', 'Grafana administrators'),
	(gen_random_uuid()::text, 'tools:argocd', 'Argo CD'),
	(gen_random_uuid()::text, 'tools:argocd-admin', 'Argo CD administrators'),
	(gen_random_uuid()::text, 'tools:rustrak', 'Rustrak'),
	(gen_random_uuid()::text, 'tools:staging', 'Staging environments')
ON CONFLICT ("slug") DO NOTHING;
