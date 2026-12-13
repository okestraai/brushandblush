import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { ENV, type Env } from '../config/env.module';
import { REDIS } from '../redis/redis.module';
import { ApiException } from '../common/api-exception';

/**
 * Port of DocuIntelli's `loginLimiters` onto Redis counters (NFR-6). Only FAILED attempts count.
 * The low limit is per account+address, so a stranger cannot easily lock someone out of their own
 * account; the higher per-account and per-address limits stop guessing from many addresses or at many accounts.
 */
@Injectable()
export class LoginLimiterService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private keys(account: string, address: string): Array<[string, number]> {
    const a = account.toLowerCase().trim().slice(0, 254) || 'no-email';
    return [
      [`rl:login-address:${address}`, this.env.LOGIN_MAX_FAILS_PER_ADDRESS],
      [`rl:login-account:${a}`, this.env.LOGIN_MAX_FAILS_PER_ACCOUNT],
      [`rl:login-pair:${a}|${address}`, this.env.LOGIN_MAX_FAILS_PER_PAIR],
    ];
  }

  private limited(retryAfterSeconds: number): ApiException {
    return new ApiException(
      HttpStatus.TOO_MANY_REQUESTS,
      'rate_limited',
      "For your account's security, we've paused sign-in attempts. Please try again in 15 minutes.",
      { retryAfterSeconds },
    );
  }

  /** Throws 429 if any counter is at its limit. Call BEFORE checking credentials. */
  async assertAllowed(account: string, address: string): Promise<void> {
    const keys = this.keys(account, address);
    const counts = await this.redis.mget(...keys.map(([k]) => k));
    for (let i = 0; i < keys.length; i++) {
      if (Number(counts[i] ?? 0) >= keys[i][1]) {
        const ttl = await this.redis.ttl(keys[i][0]);
        throw this.limited(ttl > 0 ? ttl : this.env.LOGIN_WINDOW_SECONDS);
      }
    }
  }

  async recordFailure(account: string, address: string): Promise<void> {
    const multi = this.redis.multi();
    for (const [key] of this.keys(account, address)) {
      multi.incr(key);
      multi.expire(key, this.env.LOGIN_WINDOW_SECONDS, 'NX');
    }
    await multi.exec();
  }

  /** Generic fixed-window counter for magic-link sends and TOTP attempts. Throws 429 past `max`. */
  async hit(bucket: string, max: number, windowSeconds = this.env.LOGIN_WINDOW_SECONDS): Promise<void> {
    const key = `rl:${bucket}`;
    const [[, count]] = (await this.redis.multi().incr(key).expire(key, windowSeconds, 'NX').exec()) as [[null, number]];
    if (count > max) throw this.limited(windowSeconds);
  }
}
