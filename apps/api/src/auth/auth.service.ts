import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import type Redis from 'ioredis';
import type { User } from '@prisma/client';
import {
  isStaffRole,
  type AuthResult,
  type AuthUser,
  type MagicLinkRequest,
  type OAuthProvider,
  type OAuthSignInRequest,
  type SignInRequest,
  type SignUpRequest,
  type TotpSetupResponse,
} from '@bb/contracts';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { ApiException } from '../common/api-exception';
import { randomToken, sha256 } from '../common/secret-box';
import { EMAIL_SENDER, type EmailSender } from '../providers/email/email-sender';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { LoginLimiterService } from './login-limiter.service';
import { OAuthVerifierService } from './oauth-verifier.service';
import { TokenService, type SessionMeta } from './token.service';
import { TotpService } from './totp.service';
import type { AuthContext } from './auth.types';

export interface Session {
  access: string;
  refresh: string;
  role: User['role'];
}
/** What every sign-in path returns: the public result plus, when signed in, the cookies to set. */
export interface AuthOutcome {
  result: AuthResult;
  session?: Session;
}

// Compared against when the account doesn't exist, so timing doesn't reveal which emails are registered.
const DUMMY_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEeO6Y1yGSqzqgF0qAqQd8m9ZrAi7G1K3a.';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly limiter: LoginLimiterService,
    private readonly oauth: OAuthVerifierService,
    private readonly totp: TotpService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  // ── password ────────────────────────────────────────────────────────────────
  private async assertSignupsOpen(): Promise<void> {
    if (!(await this.settings.get('SIGNUPS_ENABLED'))) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'signups_closed', 'New accounts are paused right now');
    }
  }

  async signUp(input: SignUpRequest, meta: SessionMeta): Promise<AuthOutcome> {
    await this.assertSignupsOpen();
    // M1-F11 (NFR-6): every sign-up sends an email, so cap them per client address.
    await this.limiter.hit(`signup-ip:${meta.ip ?? 'unknown'}`, this.env.SIGNUP_MAX_PER_ADDRESS, this.env.SIGNUP_WINDOW_SECONDS);
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ApiException(HttpStatus.CONFLICT, 'email_taken', 'An account with this email already exists. Sign in instead.');
    const user = await this.prisma.user.create({
      data: { email: input.email, name: input.name, passwordHash: await bcrypt.hash(input.password, this.env.BCRYPT_ROUNDS) },
    });
    // Ownership of the address is proven by the first email link they use (magic link sets emailVerifiedAt).
    await this.sendMagicLinkEmail(user.email, undefined, 'verify').catch((e) => this.logger.warn(`verify email failed: ${String(e)}`));
    return this.completeFirstFactor(user, meta);
  }

  async signIn(input: SignInRequest, meta: SessionMeta & { ip: string }): Promise<AuthOutcome> {
    await this.limiter.assertAllowed(input.email, meta.ip);
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.passwordHash || !ok || user.disabledAt) {
      await this.limiter.recordFailure(input.email, meta.ip);
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_credentials', 'Email or password is incorrect');
    }
    return this.completeFirstFactor(user, meta);
  }

  // ── magic link ──────────────────────────────────────────────────────────────
  async requestMagicLink(input: MagicLinkRequest, ip: string): Promise<void> {
    if (!(await this.settings.get('MAGIC_LINK_ENABLED'))) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'provider_disabled', 'Email sign-in links are turned off');
    }
    await this.limiter.hit(`magic:${input.email}`, this.env.MAGIC_LINK_MAX_PER_EMAIL);
    await this.limiter.hit(`magic-ip:${ip}`, this.env.MAGIC_LINK_MAX_PER_EMAIL * 10);
    await this.sendMagicLinkEmail(input.email, input.redirectTo, 'signin');
  }

  private async sendMagicLinkEmail(email: string, redirectTo: string | undefined, purpose: 'signin' | 'verify'): Promise<void> {
    const raw = randomToken(32);
    await this.prisma.magicLinkToken.create({
      data: {
        email,
        tokenHash: sha256(raw),
        redirectTo,
        expiresAt: new Date(Date.now() + this.env.MAGIC_LINK_TTL_MINUTES * 60_000),
      },
    });
    const url = `${this.env.PUBLIC_URL}/auth/magic?token=${encodeURIComponent(raw)}`;
    await this.email.send({
      to: email,
      from: this.env.EMAIL_FROM,
      subject: purpose === 'verify' ? 'Confirm your email' : 'Your sign-in link',
      text: `Use this link within ${this.env.MAGIC_LINK_TTL_MINUTES} minutes:\n\n${url}\n\nIf you didn't ask for it, ignore this email.`,
      tag: purpose === 'verify' ? 'auth.verify' : 'auth.magic_link',
      meta: { url },
    });
  }

  async verifyMagicLink(raw: string, meta: SessionMeta): Promise<AuthOutcome> {
    const now = new Date();
    const row = await this.prisma.magicLinkToken.findUnique({ where: { tokenHash: sha256(raw) } });
    const invalid = new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'This link has expired or was already used. Ask for a new one.');
    if (!row || row.usedAt || row.expiresAt < now) throw invalid;
    const { count } = await this.prisma.magicLinkToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    if (count === 0) throw invalid;
    // M1-F05 (ACC-1): a magic link signs in an existing account; it only creates one while sign-ups are open.
    let user = await this.prisma.user.findUnique({ where: { email: row.email } });
    if (!user) {
      await this.assertSignupsOpen();
      user = await this.prisma.user.upsert({ where: { email: row.email }, create: { email: row.email, emailVerifiedAt: now }, update: {} });
    }
    const verified = user.emailVerifiedAt ? user : await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
    return this.completeFirstFactor(verified, meta);
  }

  // ── Google / Apple ──────────────────────────────────────────────────────────
  async oauthSignIn(provider: OAuthProvider, input: OAuthSignInRequest, meta: SessionMeta): Promise<AuthOutcome> {
    if (!this.oauth.isEnabled(provider)) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'provider_disabled', `${provider} sign-in is not available`);
    }
    const id = await this.oauth.verify(provider, input.idToken);
    const subField = provider === 'google' ? 'googleSub' : 'appleSub';
    let user = await this.prisma.user.findUnique({ where: provider === 'google' ? { googleSub: id.sub } : { appleSub: id.sub } });
    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: id.email } });
      if (byEmail) {
        // Link only when the provider vouches for the address, or anyone could claim an account by email.
        if (!id.emailVerified) throw new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'Your email is not verified with this provider');
        user = await this.prisma.user.update({
          where: { id: byEmail.id },
          data: { [subField]: id.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() },
        });
      } else {
        // M1-F05: same rule for Google / Apple: no new accounts while sign-ups are closed.
        await this.assertSignupsOpen();
        user = await this.prisma.user.create({
          data: { email: id.email, name: input.name ?? id.name, [subField]: id.sub, emailVerifiedAt: id.emailVerified ? new Date() : null },
        });
      }
    }
    if (user.disabledAt) throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'This account is disabled');
    return this.completeFirstFactor(user, meta);
  }

  // ── second factor (ADM-11) ──────────────────────────────────────────────────
  private async completeFirstFactor(user: User, meta: SessionMeta): Promise<AuthOutcome> {
    if (user.disabledAt) throw new ApiException(HttpStatus.FORBIDDEN, 'forbidden', 'This account is disabled');
    if (isStaffRole(user.role)) {
      const mfaToken = this.tokens.signMfaChallenge(user.id);
      return { result: { status: user.totpEnabledAt ? 'mfa_required' : 'mfa_enrollment_required', mfaToken } };
    }
    return this.openSession(user, false, meta);
  }

  private async openSession(user: User, mfa: boolean, meta: SessionMeta): Promise<AuthOutcome> {
    const access = this.tokens.signAccess(user, mfa);
    const refresh = await this.tokens.issueRefresh(user, mfa, meta);
    return { result: { status: 'signed_in', user: this.toAuthUser(user, mfa) }, session: { access, refresh, role: user.role } };
  }

  private async staffFromChallenge(mfaToken: string): Promise<User> {
    const userId = this.tokens.verifyMfaChallenge(mfaToken);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.disabledAt || !isStaffRole(user.role)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'This sign-in step has expired. Start again.');
    }
    await this.limiter.hit(`totp:${user.id}`, 10);
    return user;
  }

  async mfaVerify(mfaToken: string, code: string, meta: SessionMeta & { ip?: string }): Promise<AuthOutcome> {
    const user = await this.staffFromChallenge(mfaToken);
    if (!user.totpSecretEnc || !user.totpEnabledAt) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'mfa_enrollment_required', 'Set up two-factor authentication first');
    }
    if (!(await this.totp.verify(user.id, this.totp.openSecret(user.totpSecretEnc), code))) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'mfa_invalid_code', 'That code is not valid. Try the next one.');
    }
    await this.audit.record({ actorId: user.id, action: 'auth.staff_sign_in', subjectType: 'user', subjectId: user.id, ip: meta.ip });
    return this.openSession(user, true, meta);
  }

  async mfaSetup(mfaToken: string): Promise<TotpSetupResponse> {
    const user = await this.staffFromChallenge(mfaToken);
    if (user.totpEnabledAt) throw new ApiException(HttpStatus.CONFLICT, 'conflict', 'Two-factor is already set up');
    const secret = this.totp.generateSecret();
    await this.redis.set(`totp:pending:${user.id}`, this.totp.sealSecret(secret), 'EX', 600);
    return { secret, otpauthUrl: this.totp.otpauthUrl(user.email, secret) };
  }

  async mfaEnable(mfaToken: string, code: string, meta: SessionMeta & { ip?: string }): Promise<AuthOutcome> {
    const user = await this.staffFromChallenge(mfaToken);
    if (user.totpEnabledAt) throw new ApiException(HttpStatus.CONFLICT, 'conflict', 'Two-factor is already set up');
    const pending = await this.redis.get(`totp:pending:${user.id}`);
    if (!pending) throw new ApiException(HttpStatus.BAD_REQUEST, 'invalid_token', 'Start two-factor setup again');
    if (!(await this.totp.verify(user.id, this.totp.openSecret(pending), code))) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'mfa_invalid_code', 'That code is not valid. Try the next one.');
    }
    const updated = await this.prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: pending, totpEnabledAt: new Date() } });
    await this.redis.del(`totp:pending:${user.id}`);
    await this.audit.record({ actorId: user.id, action: 'auth.totp_enabled', subjectType: 'user', subjectId: user.id, ip: meta.ip });
    return this.openSession(updated, true, meta);
  }

  // ── session ─────────────────────────────────────────────────────────────────
  async refresh(raw: string | undefined, meta: SessionMeta): Promise<AuthOutcome> {
    if (!raw) throw new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'Please sign in');
    const { user, refresh, mfa } = await this.tokens.rotateRefresh(raw, meta);
    const access = this.tokens.signAccess(user, mfa);
    return { result: { status: 'signed_in', user: this.toAuthUser(user, mfa) }, session: { access, refresh, role: user.role } };
  }

  async signOut(raw: string | undefined): Promise<void> {
    if (raw) await this.tokens.revokeRefresh(raw);
  }

  async me(auth: AuthContext): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user || user.disabledAt) throw new ApiException(HttpStatus.UNAUTHORIZED, 'unauthenticated', 'Please sign in');
    return this.toAuthUser(user, auth.mfa);
  }

  toAuthUser(user: User, mfa: boolean): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      emailVerified: user.emailVerifiedAt !== null,
      mfaVerified: mfa,
    };
  }
}
