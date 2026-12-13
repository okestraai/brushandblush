import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { WishlistsController } from './wishlists.controller';
import { WishlistsService } from './wishlists.service';

@Module({ imports: [CatalogModule], controllers: [WishlistsController], providers: [WishlistsService] })
export class WishlistsModule {}
