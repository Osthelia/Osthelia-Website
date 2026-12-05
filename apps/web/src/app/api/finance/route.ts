import { listPublicFinanceEntries } from "@/db/queries";
import { reportError } from "@/lib/monitoring/report-error";

export async function GET() {
  try {
    return Response.json(await listPublicFinanceEntries(), { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    reportError("[api/finance] could not load the entries", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
