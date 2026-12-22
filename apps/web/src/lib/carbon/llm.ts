import type { CarbonMetricValue } from "@osthelia/db/options";
import { startOfHour } from "./time";
import type { UsageRecord } from "./types";

/** Token usage sent by our services after each LLM call. */

export type LlmUsage = UsageRecord;
export type LlmErrorKey = "body" | "provider" | "service" | "model" | "inputTokens" | "cachedInputTokens" | "outputTokens";

const PROVIDERS = ["anthropic", "infomaniak"] as const;
const NAME = /^[\w.:-]{1,80}$/;
// Some model ids carry their vendor, like "Qwen/...".
const MODEL = /^[\w.:/-]{1,80}$/;
const MAX_TOKENS = 100_000_000;

const TOKEN_FIELDS: { key: "inputTokens" | "cachedInputTokens" | "outputTokens"; metric: CarbonMetricValue; required: boolean }[] = [
  { key: "inputTokens", metric: "llm_input_token", required: true },
  { key: "cachedInputTokens", metric: "llm_cached_token", required: false },
  { key: "outputTokens", metric: "llm_output_token", required: true },
];

export function parseLlmUsage(raw: unknown, now: Date): { ok: true; records: LlmUsage[] } | { ok: false; errors: Partial<Record<LlmErrorKey, string>> } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: { body: "A JSON object is expected" } };
  const body = raw as Record<string, unknown>;
  const errors: Partial<Record<LlmErrorKey, string>> = {};

  const provider = PROVIDERS.find((value) => value === body.provider);
  if (!provider) errors.provider = `Expected one of: ${PROVIDERS.join(", ")}`;
  if (typeof body.service !== "string" || !NAME.test(body.service)) errors.service = "Expected 1 to 80 letters, digits, or . : _ -";
  if (typeof body.model !== "string" || !MODEL.test(body.model)) errors.model = "Expected 1 to 80 letters, digits, or . : _ - /";
  for (const { key, required } of TOKEN_FIELDS) {
    const value = body[key];
    if (value === undefined && !required) continue;
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_TOKENS) {
      errors[key] = `Expected an integer from 0 to ${MAX_TOKENS}`;
    }
  }
  if (!provider || Object.keys(errors).length > 0) return { ok: false, errors };

  const name = `${body.service as string}/${body.model as string}`;
  const records = TOKEN_FIELDS.flatMap(({ key, metric }) => {
    const quantity = (body[key] as number | undefined) ?? 0;
    return quantity > 0 ? [{ source: provider, metric, resourceKey: name, label: name, periodStart: startOfHour(now), quantity }] : [];
  });
  return { ok: true, records };
}
