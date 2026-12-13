import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { SettingsService, type SettingView } from './settings.service';

const SetBody = z.object({ value: z.union([z.boolean(), z.number(), z.string()]) });

/** Owner-only settings API. The admin console (M6) renders it from the registry definitions. */
@Controller('admin/settings')
@Roles('owner')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  list(): Promise<SettingView[]> {
    return this.settings.list();
  }

  @Put(':key')
  set(@Param('key') key: string, @Body(new ZodPipe(SetBody)) body: z.infer<typeof SetBody>, @CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<SettingView> {
    return this.settings.set(key, body.value, auth.userId, clientIp(req));
  }
}
