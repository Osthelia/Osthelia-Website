import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Null when the call may go on, else the response refusing it. An unset token keeps the route closed. */
export function refuseToken(request: Request, expected: string | undefined): Response | null {
  if (!expected) return Response.json({ error: "This route is not configured" }, { status: 503 });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${expected}`))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}
