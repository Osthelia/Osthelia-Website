/** Why a collector failed, as a code the dashboard can translate. The detail goes to error tracking. */

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function toErrorCode(error: unknown): string {
  if (error instanceof HttpError) return `http:${error.status}`;
  return error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unknown";
}

export function readErrorCode(code: string): { key: "http" | "timeout" | "unknown"; status: string } {
  const status = /^http:(\d{3})$/.exec(code)?.[1];
  if (status) return { key: "http", status };
  return { key: code === "timeout" ? "timeout" : "unknown", status: "" };
}
