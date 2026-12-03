import nodemailer from "nodemailer";
import { CONTACT_EMAIL } from "./site";
import type { ContactInput } from "./contact";

/**
 * Sends the contact form to CONTACT_EMAIL over SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, optional SMTP_FROM).
 * Without SMTP_HOST the message is logged and not sent, outside production only: in production it throws, so the visitor is told.
 */
export async function sendContactMail(input: ContactInput): Promise<void> {
  const host = process.env.SMTP_HOST;
  if (!host) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP is not configured");
    console.info("[contact] SMTP_HOST unset, message not sent:", input);
    return;
  }

  const port = Number(process.env.SMTP_PORT ?? 587);
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });

  await transport.sendMail({
    from: process.env.SMTP_FROM ?? CONTACT_EMAIL,
    to: CONTACT_EMAIL,
    replyTo: { name: input.name, address: input.email },
    subject: `[Osthelia] ${input.subject} - ${input.name}`,
    text: `${input.message}\n\n--\n${input.name} <${input.email}>`,
  });
}
