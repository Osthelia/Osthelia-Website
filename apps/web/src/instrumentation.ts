import * as Sentry from "@sentry/nextjs";
import { monitoringConfig } from "@/lib/monitoring/config";
import { sentryOptions } from "@/lib/monitoring/sentry-options";

export const onRequestError = Sentry.captureRequestError;

export function register() {
  const { dsn, environment } = monitoringConfig();
  if (process.env.NEXT_RUNTIME === "nodejs" && dsn) Sentry.init(sentryOptions({ dsn, environment }));
}
