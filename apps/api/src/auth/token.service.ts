import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AUTH_COOKIES, UserRole, isStaffRole } from '@bb/contracts';
import type { User } from '@prisma/client';
import { ENV, type Env } from '../config/env.module';
import { PrismaService } from '../prisma/prisma.service';
import { ApiException } from '../common/api-exception';
import { randomToken, sha256 } from '../common/secret-box';
import type { AuthContext } from './auth.types';

interface AccessClaims {
  sub: string;
  role: UserRole;
  mfa: boolean;
  typ: 'access';
}
interface MfaClaims {
  sub: string;
  typ: 'mfa';
}

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

/**
 * Access JWT (short, stateless) + opaque rotating refresh token (DB-backed, hashed, with family reuse
 * detection), both in HTTP-only cookies. Ported from DocuIntelli's access/refresh design; the tokens
 * moved out of response bodies into cookies.
 */
@Injectable()
export class TokenService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  // ── access ────────────────────────────────────────────────────────────────
  signAccess(user: Pick<User, 'id' | 'role'>, mfa: boolean): string {
    const claims: AccessClaims = { sub: user.id, role: user.role, mfa, typ: 'access' };
    return jwt.sign(claims, this.env.JWT_ACCESS_SECRET, { expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS, algorithm: 'HS256' });
  }

  verifyAccess(token: string): AuthContext | null {
    try {
      const c = jwt.verify(token, this.env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessClaims;
      if (c.typ !== 'access') return null;
      const role = UserRole.safeParse(c.role);
      if (!role.success) return null;
      return { userId: c.sub, role: role.data, mfa: c.mfa === true && isStaffRole(role.data) };
    } catch {
      return null;
    }
  }

  // ── MFA challenge (between first factor and TOTP) ─────────────────────────
  signMfaChallenge(userId: string): string {
    const claims: MfaClaims = { sub: userId, typ: 'mfa' };
    return jwt.sign(claims, this.env.JWT_MFA_SECRET, { expiresIn: this.env.MFA_CHALLENGE_TTL_SECONDS, algorithm: 'HS256' });
  }

  verifyMfaChallenge(token: string): string {
    try {
      const c = jwt.verify(token, this.env.JWT_MFA_SECRET, { algorithms: ['HS256'] }) as MfaClaims;
      if (c.typ === 'mfa') return c.sub;
    } catch {
      /* fall through */
    }
    throw new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'This sign-in step has expired. Start again.');
  }

  // ── refresh ───────────────────────────────────────────────────────────────
  private refreshTtlMs(role: UserRole): number {
    return isStaffRole(role) ? this.env.ADMIN_REFRESH_TOKEN_TTL_HOURS * 3_600_000 : this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000;
  }

  async issueRefresh(user: Pick<User, 'id' | 'role'>, mfa: boolean, meta: SessionMeta, familyId?: string): Promise<string> {
    const raw = randomToken(32);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(raw),
        familyId: familyId ?? randomToken(12),
        mfaVerified: mfa,
        expiresAt: new Date(Date.now() + this.refreshTtlMs(user.role)),
        userAgent: meta.userAgent?.slice(0, 300),
        ip: meta.ip,
      },
    });
    return raw;
  }

  /** Rotate: revoke the presented token and issue a new one in the same family. Reuse revokes the family. */
  async rotateRefresh(raw: string, meta: SessionMeta): Promise<{ user: User; refresh: string; mfa: boolean }> {
    const invalid = new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'Your session has ended. Please sign in again.');
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: true } });
    if (!row) throw invalid;
    if (row.revokedAt) {
      await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw invalid;
    }
    if (row.expiresAt < new Date() || row.user.disabledAt) throw invalid;
    // Conditional revoke closes the race where two refreshes present the same token.
    const { count } = await this.prisma.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (count === 0) throw invalid;
    const mfa = row.mfaVerified && isStaffRole(row.user.role);
    const refresh = await this.issueRefresh(row.user, mfa, meta, row.familyId);
    return { user: row.user, refresh, mfa };
  }

  async revokeRefresh(raw: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { tokenHash: sha256(raw), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  // ── cookies ───────────────────────────────────────────────────────────────
  private cookieBase(): CookieOptions {
    return { httpOnly: true, secure: this.env.COOKIE_SECURE, sameSite: 'lax', ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}) };
  }

  setSessionCookies(res: Response, access: string, refresh: string, role: UserRole): void {
    const base = this.cookieBase();
    res.cookie(AUTH_COOKIES.access, access, { ...base, path: '/', maxAge: this.env.ACCESS_TOKEN_TTL_SECONDS * 1000 });
    res.cookie(AUTH_COOKIES.refresh, refresh, { ...base, path: '/api/auth', maxAge: this.refreshTtlMs(role) });
  }

  clearSessionCookies(res: Response): void {
    const base = this.cookieBase();
    res.clearCookie(AUTH_COOKIES.access, { ...base, path: '/' });
    res.clearCookie(AUTH_COOKIES.refresh, { ...base, path: '/api/auth' });
  }
}
