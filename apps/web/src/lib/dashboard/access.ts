/**
 * The dashboard has no authentication yet, so it is open only outside production.
 * In production it stays closed unless DASHBOARD_ENABLED=true is set explicitly.
 */
export function isDashboardEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.DASHBOARD_ENABLED === "true";
}
