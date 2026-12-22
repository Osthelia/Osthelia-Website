import { runCollection } from "@/lib/carbon/collect";
import { flushVisits } from "@/lib/carbon/count-visits";
import { refuseToken } from "@/lib/carbon/token";
import { reportError } from "@/lib/monitoring/report-error";

/** Called every hour by a scheduled job. */
export async function POST(request: Request) {
  const refused = refuseToken(request, process.env.CARBON_COLLECT_TOKEN);
  if (refused) return refused;
  try {
    await flushVisits().catch((error) => reportError("[carbon] visits not counted", error));
    const results = await runCollection();
    // A failed collector must fail the job too.
    return Response.json({ results }, { status: results.every((result) => result.ok) ? 200 : 502 });
  } catch (error) {
    reportError("[carbon] collection failed", error);
    return Response.json({ error: "Collection failed" }, { status: 500 });
  }
}
