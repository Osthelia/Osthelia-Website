/** Error tracking settings read at runtime, so one image serves every environment. Empty DSN = nothing is sent. */
export function monitoringConfig() {
  return {
    dsn: process.env.SENTRY_DSN || null,
    environment: process.env.SENTRY_ENVIRONMENT || null,
  };
}
