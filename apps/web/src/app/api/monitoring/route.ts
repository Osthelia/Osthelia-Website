import { monitoringConfig } from "@/lib/monitoring/config";

// Read at request time, the pages are static so the browser asks for the settings instead.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(monitoringConfig(), { headers: { "Cache-Control": "no-store" } });
}
