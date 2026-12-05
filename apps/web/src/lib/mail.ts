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

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM ?? CONTACT_EMAIL,
    to: CONTACT_EMAIL,
    replyTo: `${input.name} <${input.email}>`,
    subject: `[Osthelia] ${input.subject} - ${input.name}`,
    text: `${input.message}\n\n--\n${input.name} <${input.email}>`,
  });
  if (error) throw new Error(`Resend error: ${error.message}`);
}
