import { captureException } from "@sentry/nextjs";

export function captureBoundaryError(error: Error & { digest?: string }) {
  // An error with a digest comes from the server, which already reported it.
  if (!error.digest) captureException(error);
}
