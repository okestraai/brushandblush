import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AUTH_COOKIES,
  MagicLinkRequest,
  MagicLinkVerifyRequest,
  MfaSetupRequest,
  MfaVerifyRequest,
  OAuthProvider,
  OAuthSignInRequest,
  SignInRequest,
  SignUpRequest,
  type AuthResult,
  type AuthUser,
  type TotpSetupResponse,
} from '@bb/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { AuthService, type AuthOutcome } from './auth.service';
import { TokenService } from './token.service';
import { Authenticated, CurrentAuth } from './decorators';
import type { AuthContext } from './auth.types';

const meta = (req: Request) => ({ userAgent: req.headers['user-agent'], ip: clientIp(req) });

/** Routes match `AUTH_ROUTES` in @bb/contracts. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
  ) {}

  private finish(res: Response, outcome: AuthOutcome): AuthResult {
    if (outcome.session) this.tokens.setSessionCookies(res, outcome.session.access, outcome.session.refresh, outcome.session.role);
    res.setHeader('Cache-Control', 'no-store');
    return outcome.result;
  }

  @Post('signup')
  async signUp(@Body(new ZodPipe(SignUpRequest)) body: SignUpRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    res.status(201);
    return this.finish(res, await this.auth.signUp(body, meta(req)));
  }

  @Post('signin')
  @HttpCode(200)
  async signIn(@Body(new ZodPipe(SignInRequest)) body: SignInRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    return this.finish(res, await this.auth.signIn(body, meta(req)));
  }

  @Post('magic-link')
  @HttpCode(202)
  async magicLink(@Body(new ZodPipe(MagicLinkRequest)) body: MagicLinkRequest, @Req() req: Request): Promise<{ status: 'sent' }> {
    await this.auth.requestMagicLink(body, clientIp(req));
    return { status: 'sent' };
  }

  @Post('magic-link/verify')
  @HttpCode(200)
  async magicLinkVerify(@Body(new ZodPipe(MagicLinkVerifyRequest)) body: MagicLinkVerifyRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    return this.finish(res, await this.auth.verifyMagicLink(body.token, meta(req)));
  }

  @Post('mfa/verify')
  @HttpCode(200)
  async mfaVerify(@Body(new ZodPipe(MfaVerifyRequest)) body: MfaVerifyRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    return this.finish(res, await this.auth.mfaVerify(body.mfaToken, body.code, meta(req)));
  }

  @Post('mfa/setup')
  @HttpCode(200)
  async mfaSetup(@Body(new ZodPipe(MfaSetupRequest)) body: MfaSetupRequest, @Res({ passthrough: true }) res: Response): Promise<TotpSetupResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return this.auth.mfaSetup(body.mfaToken);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  async mfaEnable(@Body(new ZodPipe(MfaVerifyRequest)) body: MfaVerifyRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    return this.finish(res, await this.auth.mfaEnable(body.mfaToken, body.code, meta(req)));
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    try {
      return this.finish(res, await this.auth.refresh(req.cookies?.[AUTH_COOKIES.refresh], meta(req)));
    } catch (e) {
      this.tokens.clearSessionCookies(res);
      throw e;
    }
  }

  @Post('signout')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.signOut(req.cookies?.[AUTH_COOKIES.refresh]);
    this.tokens.clearSessionCookies(res);
  }

  @Get('me')
  @Authenticated()
  async me(@CurrentAuth() auth: AuthContext, @Res({ passthrough: true }) res: Response): Promise<AuthUser> {
    res.setHeader('Cache-Control', 'private, no-store');
    return this.auth.me(auth);
  }

  /** Google and Apple share one handler; each sits behind its own config flag. */
  @Post(':provider')
  @HttpCode(200)
  async oauth(@Param('provider', new ZodPipe(OAuthProvider)) provider: OAuthProvider, @Body(new ZodPipe(OAuthSignInRequest)) body: OAuthSignInRequest, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResult> {
    return this.finish(res, await this.auth.oauthSignIn(provider, body, meta(req)));
  }
}
