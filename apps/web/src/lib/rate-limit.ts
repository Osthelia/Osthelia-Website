const hits = new Map<string, number[]>();

/**
 * Sliding window limiter kept in memory, so the count is per server instance.
 * Returns true when the key is over the limit, otherwise records the hit.
 */
export function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);

  // Drop idle keys so the map cannot grow without bound.
  if (hits.size > 5000) {
    for (const [other, times] of hits) {
      if (times.every((time) => now - time >= windowMs)) hits.delete(other);
    }
  }
  return false;
}
