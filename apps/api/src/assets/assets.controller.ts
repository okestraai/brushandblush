import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AssetKind, type SignedAssetUrl } from '@bb/contracts';
import { CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import { AssetService } from './asset.service';

@Controller('assets')
export class AssetsController {
  constructor(private readonly assets: AssetService) {}

  /** CAT-5: watermarked, low-res public preview of a published catalog design. */
  @Get('previews/:assetId')
  async preview(@Param('assetId') assetId: string, @Res() res: Response): Promise<void> {
    const { body, contentType } = await this.assets.renderPublicPreview(assetId);
    res.setHeader('Content-Type', contentType);
    // Short CDN life so a retired / re-rated design drops out quickly (purge hooks can shorten it further).
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(body);
  }

  /** Signed or public URL for one asset of a design; custom designs only for their owner and moderators (CUS-7). */
  @Get('designs/:designId/:kind/url')
  @Header('Cache-Control', 'private, no-store')
  async designAssetUrl(@Param('designId') designId: string, @Param('kind') kind: string, @CurrentAuth() auth: AuthContext | undefined): Promise<SignedAssetUrl> {
    const parsed = AssetKind.safeParse(kind);
    if (!parsed.success) throw new ApiException(404, 'not_found', 'Not found');
    return this.assets.designAssetUrl(designId, parsed.data, auth);
  }
}
