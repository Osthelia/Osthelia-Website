import { validateMessage, validateSender, type MessageError, type SenderErrors } from "./contact";

export const APPLICATION_MESSAGE_MAX = 2000;

/** Value of the position field for an application that targets no listed position. */
export const SPONTANEOUS = "spontaneous";

export type ApplicationInput = { name: string; email: string; position: string; message: string };

export type ApplicationErrors = SenderErrors & { position?: "position"; message?: MessageError };

/** Values are error keys in `contact.form.errors`, or `recruitment.form.errors` for the position. */
export function validateApplication(input: ApplicationInput, positionIds: readonly string[]): ApplicationErrors {
  const errors: ApplicationErrors = validateSender(input);
  if (input.position !== SPONTANEOUS && !positionIds.includes(input.position)) errors.position = "position";
  const message = validateMessage(input.message, APPLICATION_MESSAGE_MAX);
  if (message) errors.message = message;
  return errors;
}
