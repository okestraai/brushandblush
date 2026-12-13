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

  /**
   * Rotate: revoke the presented token and issue a new one in the same family. Reuse revokes the family.
   *
   * M1-F13: two tabs refreshing at once present the same token; the loser would look like a thief and sign the user
   * out everywhere. A token that was ROTATED (not signed out or revoked) less than REFRESH_REUSE_GRACE_SECONDS ago may
   * be presented exactly once more, from the same user agent, while its family is still live; it gets a sibling
   * token. Everything else (second replay, after the window, other user agent, signed-out or revoked family) is still
   * treated as reuse and revokes the whole family.
   */
  async rotateRefresh(raw: string, meta: SessionMeta): Promise<{ user: User; refresh: string; mfa: boolean }> {
    const invalid = new ApiException(HttpStatus.UNAUTHORIZED, 'invalid_token', 'Your session has ended. Please sign in again.');
    const tokenHash = sha256(raw);
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!row) throw invalid;
    if (row.expiresAt < new Date() || row.user.disabledAt) throw invalid;
    const mfa = row.mfaVerified && isStaffRole(row.user.role);
    if (!row.revokedAt) {
      const now = new Date();
      // Conditional revoke closes the race where two refreshes present the same token.
      const { count } = await this.prisma.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: now, rotatedAt: now } });
      if (count === 1) return { user: row.user, refresh: await this.issueRefresh(row.user, mfa, meta, row.familyId), mfa };
    }
    // Already rotated or revoked: a concurrent tab inside the grace window, or reuse.
    if (await this.claimGrace(tokenHash, meta)) return { user: row.user, refresh: await this.issueRefresh(row.user, mfa, meta, row.familyId), mfa };
    await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    throw invalid;
  }

  private async claimGrace(tokenHash: string, meta: SessionMeta): Promise<boolean> {
    const graceMs = this.env.REFRESH_REUSE_GRACE_SECONDS * 1000;
    if (graceMs <= 0) return false;
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!row?.rotatedAt || row.graceUsedAt) return false;
    if (Date.now() - row.rotatedAt.getTime() > graceMs) return false;
    if ((row.userAgent ?? '') !== (meta.userAgent?.slice(0, 300) ?? '')) return false;
    // Sign-out and reuse revocation revoke without `rotatedAt`; any such token means the family is over.
    // (Counting live tokens instead would race with the winner, whose successor may not be inserted yet.)
    const ended = await this.prisma.refreshToken.count({ where: { familyId: row.familyId, revokedAt: { not: null }, rotatedAt: null } });
    if (ended > 0) return false;
    // Single use: only one sibling per rotated token.
    const { count } = await this.prisma.refreshToken.updateMany({ where: { id: row.id, graceUsedAt: null }, data: { graceUsedAt: new Date() } });
    return count === 1;
  }

  /** Support / account deletion: end every session of a user (all refresh families). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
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
