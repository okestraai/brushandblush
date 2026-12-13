import { Global, Module } from '@nestjs/common';
import { AssetService } from './asset.service';
import { AssetsController } from './assets.controller';

/**
 * Global so other lanes inject AssetService instead of reading private containers themselves
 * (commerce downloads: `signPrivate('print-files', key, { downloadName })` after their entitlement check;
 * custom outlines: `designAssetUrl(designId, 'preview', auth)`).
 */
@Global()
@Module({ controllers: [AssetsController], providers: [AssetService], exports: [AssetService] })
export class AssetModule {}
