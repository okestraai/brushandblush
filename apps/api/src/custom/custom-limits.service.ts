import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';

/**
 * NFR-6 (uploads, conversions) and MOD-17 (repeated refused uploads -> rate limit, then account review).
 * Fixed-window Redis counters. Values are deliberately in code for the MVP (DECISIONS 2026-12-13); move them
 * to settings if moderators need to tune them.
 */
export const CUSTOM_LIMITS = {
  uploadsPerUserHour: 20,
  uploadsPerIpHour: 40,
  conversionsPerUserHour: 30,
  /** MOD-17 step 1: this many refusals inside 24 h pauses uploads for the rest of the window. */
  refusalsPerDay: 3,
  /** MOD-17 step 2: this many refusals inside 7 days opens an account review case. */
  refusalsPerWeekForReview: 5,
} as const;

const HOUR = 3600;
const DAY = 86_400;

@Injectable()
export class CustomLimitsService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly prisma: PrismaService,
  ) {}

  private async count(key: string): Promise<number> {
    return Number((await this.redis.get(`rl:custom:${key}`)) ?? 0);
  }

  private async bump(key: string, windowSeconds: number): Promise<number> {
    const k = `rl:custom:${key}`;
    const [[, n]] = (await this.redis.multi().incr(k).expire(k, windowSeconds, 'NX').exec()) as [[unknown, number], unknown];
    return n;
  }

  private refused(): ApiException {
    return new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', "You've tried several photos that we couldn't use. You can try again tomorrow.", {
      refusalCode: 'rate_limited',
    });
  }

  async assertUploadAllowed(userId: string, ip: string): Promise<void> {
    if ((await this.count(`refused-day:${userId}`)) >= CUSTOM_LIMITS.refusalsPerDay) throw this.refused();
    const [u, a] = await Promise.all([this.bump(`uploads:${userId}`, HOUR), this.bump(`uploads-ip:${ip}`, HOUR)]);
    if (u > CUSTOM_LIMITS.uploadsPerUserHour || a > CUSTOM_LIMITS.uploadsPerIpHour) {
      throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', "That's a lot of photos in a short time. Please try again in an hour.", { refusalCode: 'rate_limited' });
    }
  }

  async assertConversionAllowed(userId: string): Promise<void> {
    if ((await this.bump(`convert:${userId}`, HOUR)) > CUSTOM_LIMITS.conversionsPerUserHour) {
      throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', 'Please wait a little before drawing another outline.');
    }
  }

  /** Call for every refused upload. Opens one account-review case per user when the weekly threshold is crossed. */
  async recordRefusal(userId: string, uploadId: string): Promise<void> {
    await this.bump(`refused-day:${userId}`, DAY);
    const week = await this.bump(`refused-week:${userId}`, 7 * DAY);
    if (week >= CUSTOM_LIMITS.refusalsPerWeekForReview) {
      const open = await this.prisma.moderationCase.findFirst({
        where: { queue: 'upload', reason: 'repeated_refusals', status: { not: 'decided' }, signals: { path: ['userId'], equals: userId } },
      });
      if (!open) {
        await this.prisma.moderationCase.create({
          data: { queue: 'upload', subjectType: 'upload', subjectId: uploadId, reason: 'repeated_refusals', signals: { userId, refusalsThisWeek: week } },
        });
      }
    }
  }
}
