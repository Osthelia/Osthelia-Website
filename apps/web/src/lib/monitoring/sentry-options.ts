export type SentrySettings = {
  dsn: string;
  environment?: string | null;
};

/** Shared by the server and browser init. Events go to Rustrak (Sentry protocol), without cookies, headers, bodies or user data. */
export function sentryOptions({ dsn, environment }: SentrySettings) {
  return {
    dsn,
    environment: environment || undefined,
    // Errors only, no performance tracing.
    tracesSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      genAI: { inputs: false, outputs: false },
    },
  };
}
