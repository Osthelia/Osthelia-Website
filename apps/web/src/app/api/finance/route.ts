import { listPublicFinanceEntries } from "@/db/queries";

export async function GET() {
  try {
    return Response.json(await listPublicFinanceEntries(), { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    console.error("[api/finance] could not load the entries", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
