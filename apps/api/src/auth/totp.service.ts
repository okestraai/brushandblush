import { Inject, Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import type Redis from 'ioredis';
import { ENV, type Env } from '../config/env.module';
import { REDIS } from '../redis/redis.module';
import { open, seal } from '../common/secret-box';

authenticator.options = { window: 1, step: 30, digits: 6 };

/** ADM-11 TOTP via otplib (as DocuIntelli business/api). Secrets sealed with AES-256-GCM at rest. */
@Injectable()
export class TotpService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  generateSecret(): string {
    return authenticator.generateSecret();
  }

  otpauthUrl(email: string, secret: string): string {
    return authenticator.keyuri(email, this.env.TOTP_ISSUER, secret);
  }

  sealSecret(secret: string): string {
    return seal(secret, this.env.MFA_ENC_KEY);
  }

  openSecret(sealed: string): string {
    return open(sealed, this.env.MFA_ENC_KEY);
  }

  /** Valid code and not already used in its window (replay protection). */
  async verify(userId: string, secret: string, code: string): Promise<boolean> {
    if (!authenticator.check(code, secret)) return false;
    const fresh = await this.redis.set(`totp:used:${userId}:${code}`, '1', 'EX', 120, 'NX');
    return fresh === 'OK';
  }
}
