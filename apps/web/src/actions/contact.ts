"use server";

import { clientIp } from "@/lib/client-ip";
import { validateContact, type ContactErrors } from "@/lib/contact";
import { sendContactMail } from "@/lib/mail";
import { isRateLimited } from "@/lib/rate-limit";
import { reportError } from "@/lib/monitoring/report-error";

export type ContactResult = { ok: true } | { ok: false; errors?: ContactErrors; rateLimited?: true };

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 10 * 60 * 1000;

export async function submitContact(formData: FormData): Promise<ContactResult> {
  // Honeypot: real visitors never see this field, bots fill it. Pretend it worked.
  if (String(formData.get("website") ?? "")) return { ok: true };

  const input = {
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    subject: String(formData.get("subject") ?? ""),
    message: String(formData.get("message") ?? ""),
  };

  const errors = validateContact(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  if (isRateLimited(`contact:${await clientIp()}`, RATE_LIMIT, RATE_WINDOW_MS)) return { ok: false, rateLimited: true };

  try {
    await sendContactMail(input);
  } catch (error) {
    reportError("[contact] send failed", error);
    return { ok: false };
  }
  return { ok: true };
}
