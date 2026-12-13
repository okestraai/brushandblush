import { Controller, Get, Header, Inject } from '@nestjs/common';
import type Redis from 'ioredis';
import type { HealthResponse } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

const VERSION = process.env.npm_package_version ?? '0.1.0';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async health(): Promise<HealthResponse> {
    const [database, redis] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'up' as const, () => 'down' as const),
      this.redis.ping().then(() => 'up' as const, () => 'down' as const),
    ]);
    return {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      service: 'api',
      version: VERSION,
      checks: { database, redis },
      time: new Date().toISOString(),
    };
  }
}
