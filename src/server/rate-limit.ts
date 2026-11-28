/**
 * A small fixed-window rate limiter, kept in memory. Enough to slow down
 * password guessing against a single self-hosted server; a multi-server
 * deployment would move this into shared storage.
 */
const holder = globalThis as unknown as { ledgerlyRateLimits?: Map<string, { count: number; resetAt: number }> };

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until another attempt is allowed (0 when allowed). */
  retryAfter: number;
}

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  holder.ledgerlyRateLimits ??= new Map();
  const buckets = holder.ledgerlyRateLimits;
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }
  if (bucket.count >= limit) return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  bucket.count += 1;
  return { allowed: true, retryAfter: 0 };
}

/** Forget a key's attempts, e.g. after a successful sign-in. */
export function resetRateLimit(key: string): void {
  holder.ledgerlyRateLimits?.delete(key);
}
