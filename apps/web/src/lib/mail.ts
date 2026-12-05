import { Resend } from "resend";
import { CONTACT_EMAIL } from "./site";
import type { ContactInput } from "./contact";

/**
 * Sends the contact form to CONTACT_EMAIL through Resend (RESEND_API_KEY, optional RESEND_FROM).
 * Without RESEND_API_KEY the message is logged and not sent, outside production only: in production it throws, so the visitor is told.
 */
export async function sendContactMail(input: ContactInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV === "production") throw new Error("Resend is not configured");
    console.info("[contact] RESEND_API_KEY unset, message not sent:", input);
    return;
  }

  // The name ends up in headers: no line breaks or address delimiters.
  const name = input.name
    .replace(/[\r\n<>"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM ?? CONTACT_EMAIL,
    to: CONTACT_EMAIL,
    replyTo: `${name} <${input.email.trim()}>`,
    subject: `[Osthelia] ${input.subject}: ${name}`,
    text: `${input.message}\n\n--\n${name} <${input.email.trim()}>`,
  });
  if (error) throw new Error(`Resend error: ${error.message}`);
}
