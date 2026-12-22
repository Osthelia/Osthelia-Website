import { getFinanceEntry } from "@/db/queries";
import { hasDashboardAccess } from "@/lib/dashboard/access";
import { readReceiptFile } from "@/lib/receipts/storage";
import { reportError } from "@/lib/monitoring/report-error";

/** Inline disposition with an ASCII fallback and the real name in the RFC 5987 form. */
function contentDisposition(name: string): string {
  const fallback = name.replace(/[^ -~]/g, "_").replace(/["\\]/g, "_");
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Full receipt of an entry, for the dashboard only. Never cached, never public. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasDashboardAccess())) return new Response("Not found", { status: 404 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const entry = await getFinanceEntry(id);
    if (!entry?.receiptFileId || !entry.receiptMime) return new Response("Not found", { status: 404 });
    const bytes = await readReceiptFile("private", entry.receiptFileId);
    if (!bytes) return Response.json({ error: "Service unavailable" }, { status: 503 });
    return new Response(bytes as BodyInit, {
      headers: {
        "Content-Type": entry.receiptMime,
        "Content-Disposition": contentDisposition(entry.receiptName ?? "receipt"),
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (error) {
    reportError("[api/dashboard/receipts] could not load the receipt", error);
    return Response.json({ error: "Service unavailable" }, { status: 503 });
  }
}
