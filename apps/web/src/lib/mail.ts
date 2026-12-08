import { Resend } from "resend";
import { EMAILS } from "./site";
import type { ContactInput } from "./contact";

type Mail = { to: string; name: string; email: string; subject: string; message: string };

/**
 * Sends a form message through Resend (RESEND_API_KEY, optional RESEND_FROM), with the visitor as reply address.
 * Without RESEND_API_KEY the message is logged and not sent, outside production only: in production it throws, so the visitor is told.
 */
async function sendFormMail({ to, email, subject, message, ...mail }: Mail): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV === "production") throw new Error("Resend is not configured");
    console.info("[mail] RESEND_API_KEY unset, message not sent:", { to, email, subject, message });
    return;
  }

  // The name ends up in headers: no line breaks or address delimiters.
  const name = mail.name
    .replace(/[\r\n<>"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: process.env.RESEND_FROM ?? EMAILS.sender,
    to,
    replyTo: `${name} <${email.trim()}>`,
    subject: `[Osthelia] ${subject}: ${name}`,
    text: `${message}\n\n--\n${name} <${email.trim()}>`,
  });
  if (error) throw new Error(`Resend error: ${error.message}`);
}

export function sendContactMail(input: ContactInput): Promise<void> {
  return sendFormMail({ ...input, to: EMAILS.contactInbox });
}

export function sendApplicationMail({ position, ...input }: { name: string; email: string; position: string; message: string }): Promise<void> {
  return sendFormMail({ ...input, to: EMAILS.applicationInbox, subject: `Application, ${position}` });
}
