"use server";

import { MESSAGE_MAX, validateContact, type ContactErrors } from "@/lib/contact";
import { sendContactMail } from "@/lib/mail";

export type ContactResult = { ok: true } | { ok: false; errors?: ContactErrors };

export async function submitContact(formData: FormData): Promise<ContactResult> {
  // Honeypot: real visitors never see this field, bots fill it. Pretend it worked.
  if (String(formData.get("website") ?? "")) return { ok: true };

  const input = {
    name: String(formData.get("name") ?? "").slice(0, 200),
    email: String(formData.get("email") ?? "").slice(0, 320),
    subject: String(formData.get("subject") ?? ""),
    message: String(formData.get("message") ?? "").slice(0, MESSAGE_MAX),
  };

  const errors = validateContact(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  try {
    await sendContactMail(input);
  } catch (error) {
    console.error("[contact] send failed", error);
    return { ok: false };
  }
  return { ok: true };
}
