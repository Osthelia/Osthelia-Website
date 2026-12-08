export const SUBJECTS = ["projects", "partnership", "volunteering", "other"] as const;
export type Subject = (typeof SUBJECTS)[number];

export const NAME_MAX = 200;
export const EMAIL_MAX = 320;
export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 1000;

export type ContactInput = { name: string; email: string; subject: string; message: string };

export type SenderErrors = {
  name?: "name" | "nameTooLong";
  email?: "emailRequired" | "emailInvalid" | "emailTooLong";
};
export type MessageError = "message" | "messageTooLong";
export type ContactErrors = SenderErrors & { subject?: "subject"; message?: MessageError };

export function validateSender(input: { name: string; email: string }): SenderErrors {
  const errors: SenderErrors = {};
  const name = input.name.trim();
  if (!name) errors.name = "name";
  else if (name.length > NAME_MAX) errors.name = "nameTooLong";
  const email = input.email.trim();
  if (!email) errors.email = "emailRequired";
  else if (email.length > EMAIL_MAX) errors.email = "emailTooLong";
  else if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(email)) errors.email = "emailInvalid";
  return errors;
}

export function validateMessage(value: string, max: number): MessageError | undefined {
  const message = value.trim();
  if (message.length < MESSAGE_MIN) return "message";
  if (message.length > max) return "messageTooLong";
}

/** Shared by the form (instant feedback) and the server action (the real check). Values are error keys in `contact.form.errors`. */
export function validateContact(input: ContactInput): ContactErrors {
  const errors: ContactErrors = validateSender(input);
  if (!(SUBJECTS as readonly string[]).includes(input.subject)) errors.subject = "subject";
  const message = validateMessage(input.message, MESSAGE_MAX);
  if (message) errors.message = message;
  return errors;
}
