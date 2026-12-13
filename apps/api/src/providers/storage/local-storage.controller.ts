import { Controller, Get, HttpStatus, Inject, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { StorageContainer } from '@bb/contracts';
import { ApiException } from '../../common/api-exception';
import { STORAGE_SERVICE, type StorageService } from './storage-service';
import { LocalStorageService } from './local-storage.service';

/** Serves local-driver signed URLs. Only active when STORAGE_DRIVER=local; 404 otherwise. */
@Controller('storage/local')
export class LocalStorageController {
  constructor(@Inject(STORAGE_SERVICE) private readonly storage: StorageService) {}

  @Get(':container/*key')
  async serve(
    @Param('container') container: string,
    @Param('key') keyParts: string | string[],
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Query('name') name: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const notFound = new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Not found');
    if (!(this.storage instanceof LocalStorageService)) throw notFound;
    const parsed = StorageContainer.safeParse(container);
    const key = Array.isArray(keyParts) ? keyParts.join('/') : keyParts;
    if (!parsed.success || !sig || !this.storage.verify(container, key, Number(exp), name ?? '', sig)) throw notFound;
    try {
      const { stream, contentType } = await this.storage.stream(parsed.data, key);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (name) res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/"/g, '')}"`);
      stream.pipe(res);
    } catch {
      throw notFound;
    }
  }
}
