export const SUBJECTS = ["projects", "partnership", "volunteering", "other"] as const;
export type Subject = (typeof SUBJECTS)[number];

export const NAME_MAX = 200;
export const EMAIL_MAX = 320;
export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 1000;

export type ContactInput = { name: string; email: string; subject: string; message: string };

export type ContactErrors = Partial<
  Record<
    "name" | "email" | "subject" | "message",
    "name" | "nameTooLong" | "emailRequired" | "emailInvalid" | "emailTooLong" | "subject" | "message" | "messageTooLong"
  >
>;

/** Shared by the form (instant feedback) and the server action (the real check). Values are error keys in `contact.form.errors`. */
export function validateContact(input: ContactInput): ContactErrors {
  const errors: ContactErrors = {};
  const name = input.name.trim();
  if (!name) errors.name = "name";
  else if (name.length > NAME_MAX) errors.name = "nameTooLong";
  const email = input.email.trim();
  if (!email) errors.email = "emailRequired";
  else if (email.length > EMAIL_MAX) errors.email = "emailTooLong";
  else if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(email)) errors.email = "emailInvalid";
  if (!(SUBJECTS as readonly string[]).includes(input.subject)) errors.subject = "subject";
  const message = input.message.trim();
  if (message.length < MESSAGE_MIN) errors.message = "message";
  else if (message.length > MESSAGE_MAX) errors.message = "messageTooLong";
  return errors;
}
