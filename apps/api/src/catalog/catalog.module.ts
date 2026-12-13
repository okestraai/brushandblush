import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { SeoController } from './seo.controller';
import { SeoService } from './seo.service';

@Module({
  controllers: [CatalogController, SeoController],
  providers: [CatalogService, SeoService],
  exports: [CatalogService],
})
export class CatalogModule {}
