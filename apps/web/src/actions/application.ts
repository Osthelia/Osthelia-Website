"use server";

import { listOpenPositions } from "@/db/queries";
import { SPONTANEOUS, validateApplication, type ApplicationErrors } from "@/lib/application";
import { clientIp } from "@/lib/client-ip";
import { sendApplicationMail } from "@/lib/mail";
import { reportError } from "@/lib/monitoring/report-error";
import { isRateLimited } from "@/lib/rate-limit";

export type ApplicationResult = { ok: true } | { ok: false; errors?: ApplicationErrors; rateLimited?: true };

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 10 * 60 * 1000;

export async function submitApplication(formData: FormData): Promise<ApplicationResult> {
  // Honeypot: real visitors never see this field, bots fill it. Pretend it worked.
  if (String(formData.get("website") ?? "")) return { ok: true };

  const input = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    position: String(formData.get("position") ?? ""),
    message: String(formData.get("message") ?? ""),
  };

  try {
    // A spontaneous application does not depend on the database.
    const positions = input.position === SPONTANEOUS ? [] : await listOpenPositions();
    const errors = validateApplication(
      input,
      positions.map((position) => position.id),
    );
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    if (isRateLimited(`apply:${await clientIp()}`, RATE_LIMIT, RATE_WINDOW_MS)) return { ok: false, rateLimited: true };

    const title = positions.find((position) => position.id === input.position)?.title ?? "spontaneous";
    await sendApplicationMail({ ...input, position: title });
  } catch (error) {
    reportError("[recruitment] application not sent", error);
    return { ok: false };
  }
  return { ok: true };
}
