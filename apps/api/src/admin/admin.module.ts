import { Module } from '@nestjs/common';
import { CommerceModule } from '../commerce/commerce.module';
import { AdminConsoleController, CatalogAdminController, CommerceAdminController, ReviewQueueController } from './admin-console.controller';
import { DesignAdminService } from './design-admin.service';
import { OrdersAdminService } from './orders-admin.service';
import { PrintPackageService } from './print-package.service';
import { KitsAdminController, KitsAdminService } from './kits-admin';

/**
 * M6 admin console API (admin-pipeline-engineer), under /api/admin. Orders use commerce's services; settings
 * (/api/admin/settings), upload moderation (/api/admin/moderation/uploads) and customer review moderation
 * (/api/reviews/moderation) live in their own lanes and the console calls them directly.
 */
@Module({
  imports: [CommerceModule],
  controllers: [AdminConsoleController, ReviewQueueController, CatalogAdminController, CommerceAdminController, KitsAdminController],
  providers: [DesignAdminService, OrdersAdminService, PrintPackageService, KitsAdminService],
  exports: [DesignAdminService],
})
export class AdminModule {}
