import { captureException } from "@sentry/nextjs";

/** Logs a handled failure and reports it to error tracking, for errors caught before Next.js can see them. */
export function reportError(label: string, error: unknown) {
  console.error(label, error);
  captureException(error, { tags: { scope: label } });
}
