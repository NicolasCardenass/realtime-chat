import type { RedisClientType } from "redis";

export type LimitResult = { allowed: boolean; retryAfterMs: number; remaining: number };

/** Fixed-window rate limiter: at most `limit` hits per key per window. */
export interface RateLimiter {
  hit(key: string): Promise<LimitResult>;
}

type Rule = { limit: number; windowMs: number };

export class MemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly rule: Rule,
    private readonly now: () => number = Date.now,
  ) {}

  async hit(key: string): Promise<LimitResult> {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.rule.windowMs };
      this.windows.set(key, window);
      this.prune(now);
    }
    window.count += 1;
    return {
      allowed: window.count <= this.rule.limit,
      retryAfterMs: window.count <= this.rule.limit ? 0 : window.resetAt - now,
      remaining: Math.max(0, this.rule.limit - window.count),
    };
  }

  private prune(now: number) {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) if (window.resetAt <= now) this.windows.delete(key);
  }
}

/**
 * Same rule, shared by every instance through Redis: INCR the window's counter
 * and set its expiry atomically, so limits hold no matter which server a user hits.
 */
export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: RedisClientType,
    private readonly rule: Rule,
    private readonly prefix: string,
  ) {}

  async hit(key: string): Promise<LimitResult> {
    const redisKey = `${this.prefix}:${key}`;
    const [count, ttl] = (await this.redis
      .multi()
      .incr(redisKey)
      .pExpire(redisKey, this.rule.windowMs, "NX")
      .pTTL(redisKey)
      .exec()
      .then((replies) => [replies[0], replies[2]])) as [number, number];
    return {
      allowed: count <= this.rule.limit,
      retryAfterMs: count <= this.rule.limit ? 0 : Math.max(ttl, 0),
      remaining: Math.max(0, this.rule.limit - count),
    };
  }
}
