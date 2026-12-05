import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/monitoring/sentry-options";

type Config = { dsn: string | null; environment: string | null };

// The pages are static, so the settings come from the server at runtime. Errors before this resolves are missed.
fetch("/api/monitoring", { cache: "no-store" })
  .then((response) => (response.ok ? (response.json() as Promise<Config>) : null))
  .then((config) => {
    if (config?.dsn) Sentry.init(sentryOptions({ dsn: config.dsn, environment: config.environment ?? undefined }));
  })
  .catch(() => {});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
