import { saveVisits } from "@/db/carbon";
import { refuseToken } from "@/lib/carbon/token";
import { parseVisits } from "@/lib/carbon/visits";
import { reportError } from "@/lib/monitoring/report-error";

export async function POST(request: Request) {
  const refused = refuseToken(request, process.env.CARBON_INGEST_TOKEN);
  if (refused) return refused;
  const parsed = parseVisits(await request.json().catch(() => null), new Date());
  if (!parsed.ok) return Response.json({ errors: parsed.errors }, { status: 400 });
  try {
    await saveVisits(parsed.record);
    return new Response(null, { status: 204 });
  } catch (error) {
    reportError("[carbon] visits not saved", error);
    return Response.json({ error: "Not saved" }, { status: 500 });
  }
}
