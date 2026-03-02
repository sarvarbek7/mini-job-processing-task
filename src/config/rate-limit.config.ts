/**
 * Rate limit configuration per task type.
 * Key = task type, value = { max: number, windowSeconds: number }
 *
 * This is a global (not per-user) rate limit.
 * Tradeoff: Global limits are simpler and protect downstream systems
 * uniformly. Per-user limits would be fairer but more complex.
 */
export interface RateLimitRule {
  max: number;
  windowSeconds: number;
}

export const RATE_LIMIT_CONFIG: Record<string, RateLimitRule> = {
  email: { max: 5, windowSeconds: 60 },
  report: { max: 2, windowSeconds: 60 },
};
