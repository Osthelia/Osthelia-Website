export const SUBJECTS = ["projects", "partnership", "volunteering", "other"] as const;
export type Subject = (typeof SUBJECTS)[number];

export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 1000;

export type ContactInput = { name: string; email: string; subject: string; message: string };

export type ContactErrors = Partial<Record<"name" | "email" | "subject" | "message", "name" | "emailRequired" | "emailInvalid" | "subject" | "message">>;

/** Shared by the form (instant feedback) and the server action (the real check). Values are error keys in `contact.form.errors`. */
export function validateContact(input: ContactInput): ContactErrors {
  const errors: ContactErrors = {};
  if (!input.name.trim()) errors.name = "name";
  const email = input.email.trim();
  if (!email) errors.email = "emailRequired";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = "emailInvalid";
  if (!(SUBJECTS as readonly string[]).includes(input.subject)) errors.subject = "subject";
  if (input.message.trim().length < MESSAGE_MIN) errors.message = "message";
  return errors;
}
