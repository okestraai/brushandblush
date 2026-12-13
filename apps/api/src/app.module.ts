import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { EnvModule } from './config/env.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuditModule } from './audit/audit.service';
import { SettingsModule } from './settings/settings.module';
import { QueueModule } from './queue/queue.service';
import { ProvidersModule } from './providers/providers.module';
import { IntegrityModule } from './integrity/design-integrity.service';
import { AuthModule } from './auth/auth.module';
import { AccessGuard, SessionGuard } from './auth/guards';
import { HealthController } from './health/health.controller';
import { AdminController } from './admin/admin.controller';
import { HttpExceptionFilter } from './common/http-exception.filter';

@Module({
  imports: [EnvModule, PrismaModule, RedisModule, AuditModule, SettingsModule, QueueModule, ProvidersModule, IntegrityModule, AuthModule],
  controllers: [HealthController, AdminController],
  providers: [
    // Order matters: SessionGuard attaches req.auth, AccessGuard enforces @Authenticated/@Roles.
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
