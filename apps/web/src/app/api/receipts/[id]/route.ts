import { getFinanceEntry } from "@/db/queries";
import { readReceiptFile } from "@/lib/receipts/storage";
import { reportError } from "@/lib/monitoring/report-error";

/** Anonymized receipt of an entry, the only receipt ever served publicly. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const entry = await getFinanceEntry(id);
    if (!entry?.receiptPublicFileId || !entry.receiptPublicMime) return new Response("Not found", { status: 404 });
    const bytes = await readReceiptFile("public", entry.receiptPublicFileId);
    if (!bytes) return Response.json({ error: "Service unavailable" }, { status: 503 });
    return new Response(bytes as BodyInit, {
      headers: {
        "Content-Type": entry.receiptPublicMime,
        "Content-Disposition": 'inline; filename="receipt"',
        "Cache-Control": "public, max-age=0, s-maxage=60",
      },
    });
  } catch (error) {
    reportError("[api/receipts] could not load the receipt", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
