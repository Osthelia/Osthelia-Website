import { addLlmUsage } from "@/db/carbon";
import { parseLlmUsage } from "@/lib/carbon/llm";
import { refuseToken } from "@/lib/carbon/token";
import { reportError } from "@/lib/monitoring/report-error";

export async function POST(request: Request) {
  const refused = refuseToken(request, process.env.CARBON_INGEST_TOKEN);
  if (refused) return refused;
  const parsed = parseLlmUsage(await request.json().catch(() => null), new Date());
  if (!parsed.ok) return Response.json({ errors: parsed.errors }, { status: 400 });
  try {
    if (parsed.records.length > 0) await addLlmUsage(parsed.records);
    return new Response(null, { status: 204 });
  } catch (error) {
    reportError("[carbon] LLM usage not saved", error);
    return Response.json({ error: "Not saved" }, { status: 500 });
  }
}
