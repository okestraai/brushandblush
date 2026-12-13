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
import { AssetModule } from './assets/assets.module';
import { CatalogModule } from './catalog/catalog.module';
import { ReviewsModule } from './reviews/reviews.module';
import { WishlistsModule } from './wishlists/wishlists.module';
import { AccountModule } from './account/account.module';
import { CommerceModule } from './commerce/commerce.module';
import { CustomModule } from './custom/custom.module';
import { AdminModule } from './admin/admin.module';
import { LlmModule } from './llm/llm.module';

@Module({
  imports: [EnvModule, PrismaModule, RedisModule, AuditModule, SettingsModule, QueueModule, ProvidersModule, IntegrityModule, AuthModule, AssetModule, CatalogModule, ReviewsModule, WishlistsModule, AccountModule, CommerceModule, CustomModule, AdminModule, LlmModule],
  controllers: [HealthController, AdminController],
  providers: [
    // Order matters: SessionGuard attaches req.auth, AccessGuard enforces @Authenticated/@Roles.
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
