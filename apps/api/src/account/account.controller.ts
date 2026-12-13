import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountDeleteRequest, type AccountDeleteResponse } from '@bb/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { Authenticated, CurrentAuth } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { TokenService } from '../auth/token.service';
import { AccountService } from './account.service';

/** ACC-4. Routes match `ACCOUNT_ROUTES` in @bb/contracts. */
@Controller('account')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly tokens: TokenService,
  ) {}

  @Post('delete')
  @HttpCode(200)
  @Authenticated()
  async delete(
    @Body(new ZodPipe(AccountDeleteRequest)) _body: AccountDeleteRequest,
    @CurrentAuth() auth: AuthContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccountDeleteResponse> {
    await this.accounts.deleteOwnAccount(auth.userId, clientIp(req));
    this.tokens.clearSessionCookies(res);
    res.setHeader('Cache-Control', 'no-store');
    return { status: 'deleted' };
  }
}
