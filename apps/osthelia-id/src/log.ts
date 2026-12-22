import type { ErrorHandler } from "hono";

// Drizzle puts the bound parameters of a failed query into the error's message and `params`, and Postgres repeats
// offending values in `detail` (`Key (token)=(…) already exists`). Tokens and password hashes must not reach the log.
const valueFields = new Set(["params", "detail"]);
const stripParams = (text: string) => text.replace(/\nparams: [\s\S]*$/, "");

/** The value with bound query parameters taken out, for logging. Errors are copied, causes included. */
export function withoutQueryValues(value: unknown): unknown {
  if (typeof value === "string") return stripParams(value);
  if (!(value instanceof Error)) return value;

  const message = stripParams(value.message);
  const copy = new Error(message, value.cause === undefined ? undefined : { cause: withoutQueryValues(value.cause) });
  copy.name = value.name;
  copy.stack = value.stack?.replace(value.message, message);
  for (const [key, field] of Object.entries(value)) {
    if (!valueFields.has(key) && key !== "cause") Object.assign(copy, { [key]: field });
  }
  return copy;
}

/** Hono's default error handler, logging without query parameters. */
export const onError: ErrorHandler = (error, c) => {
  if ("getResponse" in error) {
    const response = error.getResponse();
    return c.newResponse(response.body, response);
  }
  console.error(withoutQueryValues(error));
  return c.text("Internal Server Error", 500);
};
