const hits = new Map<string, { times: number[]; windowMs: number }>();
const SWEEP_EVERY_MS = 60_000;
let sweptAt = 0;

/**
 * Sliding window limiter kept in memory, so the count is per server instance.
 * Returns true when the key is over the limit, otherwise records the hit.
 */
export function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key)?.times ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, { times: recent, windowMs });
    return true;
  }
  recent.push(now);
  hits.set(key, { times: recent, windowMs });

  // Drop idle keys so the map cannot grow without bound, each one according to its own window.
  if (hits.size > 5000 && now - sweptAt >= SWEEP_EVERY_MS) {
    sweptAt = now;
    for (const [other, entry] of hits) {
      if (entry.times.every((time) => now - time >= entry.windowMs)) hits.delete(other);
    }
  }
  return false;
}
