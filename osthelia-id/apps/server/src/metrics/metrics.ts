import type { Context, Next } from "hono";

/**
 * Request counters for one app, in the Prometheus text format, plus the process memory. Written by hand so the
 * service needs no metrics library.
 */
export function createMetrics(memory: () => NodeJS.MemoryUsage = process.memoryUsage) {
  let requests = 0;
  let errors = 0;

  const middleware = async (_c: Context, next: Next) => {
    requests++;
    await next();
  };

  // Checked after the handler, so a 5xx from any route counts, including ones Hono turned into an error response.
  const countErrors = async (c: Context, next: Next) => {
    await next();
    if (c.res.status >= 500) errors++;
  };

  const render = () => {
    const usage = memory();
    return [
      "# HELP osthelia_http_requests_total HTTP requests handled.",
      "# TYPE osthelia_http_requests_total counter",
      `osthelia_http_requests_total ${requests}`,
      "# HELP osthelia_http_errors_total Requests answered with a 5xx status.",
      "# TYPE osthelia_http_errors_total counter",
      `osthelia_http_errors_total ${errors}`,
      "# HELP osthelia_process_resident_memory_bytes Resident set size of the process.",
      "# TYPE osthelia_process_resident_memory_bytes gauge",
      `osthelia_process_resident_memory_bytes ${usage.rss}`,
      "# HELP osthelia_process_heap_used_bytes V8 heap in use.",
      "# TYPE osthelia_process_heap_used_bytes gauge",
      `osthelia_process_heap_used_bytes ${usage.heapUsed}`,
      "",
    ].join("\n");
  };

  return { middleware, countErrors, render };
}
