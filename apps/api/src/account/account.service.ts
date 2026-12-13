import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { isStaffRole, type OrderStatus, type StorageContainer } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { STORAGE_SERVICE, type StorageService } from '../providers/storage/storage-service';

/** Orders still being made or shipped. Deleting the account waits for them (EC-ACC-01). */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = ['paid', 'on_hold', 'in_production', 'shipped'];

export interface AccountDeletionResult {
  /** `tombstone`: the row was kept, anonymised (legal hold or audit history); `deleted`: the row is gone. */
  mode: 'tombstone' | 'deleted';
  frozenUploadsRetained: number;
  uploadsDeleted: number;
  customDesignsDeleted: number;
}

/** Email given to a tombstoned row: unique, unroutable (.invalid is reserved, RFC 2606), no personal data. */
export const tombstoneEmail = (userId: string) => `deleted-${userId}@deleted.invalid`;

/**
 * ACC-4 account deletion (DECISIONS "Account deletion: tombstone when a hold or audit history exists").
 *
 *  1. Refuses while an order is open (EC-ACC-01).
 *  2. Ends every session; deletes addresses, carts, wishlists, reviews, and every upload that is NOT frozen
 *     (with its conversion jobs), plus custom designs not derived from a frozen upload.
 *  3. Frozen (legal-hold, MOD-10) uploads, their scan results, moderation cases and any design derived from them are
 *     kept. They stay linked to the user id only, and the user row is blanked (tombstone), so the held records carry
 *     no name, email, password or sign-in identity.
 *  4. If the user has a hold or ever acted in the audit log (ADM-10, append-only), the row is tombstoned; otherwise
 *     it is hard-deleted.
 * Orders are kept (tax / chargeback records) and detached from the account by the existing SET NULL.
 * Blob deletion is best effort after the database commit; failures are logged for the retention sweep.
 */
@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  /** Customer self-service entry point. Staff accounts are disabled by the owner, not self-deleted. */
  async deleteOwnAccount(userId: string, ip?: string): Promise<AccountDeletionResult> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user && isStaffRole(user.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'staff_account', 'Staff accounts are closed by the store owner');
    }
    return this.deleteAccount(userId, { actorId: null, ip });
  }

  /**
   * Deletes (or tombstones) any account. `actorId` is the staff member acting, or null for self-service (a
   * self-service audit row names no actor, so it never pins the row it is about).
   */
  async deleteAccount(userId: string, opts: { actorId: string | null; ip?: string }): Promise<AccountDeletionResult> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Account not found');

    const openOrders = await this.prisma.order.count({ where: { userId, status: { in: [...OPEN_ORDER_STATUSES] } } });
    if (openOrders > 0) {
      throw new ApiException(HttpStatus.CONFLICT, 'open_orders', 'Your account can be deleted once your open orders have been delivered');
    }

    const blobs: Array<{ container: StorageContainer; key: string }> = [];
    const result = await this.prisma.$transaction(async (tx) => {
      const uploads = await tx.upload.findMany({ where: { userId }, select: { id: true, status: true, storageKey: true } });
      const frozen = uploads.filter((u) => u.status === 'frozen');
      const deletable = uploads.filter((u) => u.status !== 'frozen');

      // Custom designs: keep only those produced from a frozen upload (evidence under the same hold).
      const designs = await tx.design.findMany({
        where: { ownerUserId: userId },
        select: { id: true, sourceJob: { select: { upload: { select: { status: true } } } }, assets: { select: { container: true, storageKey: true } } },
      });
      const deletableDesigns = designs.filter((d) => d.sourceJob?.upload.status !== 'frozen');

      const reviews = await tx.review.findMany({ where: { userId }, select: { photoKeys: true } });
      for (const r of reviews) for (const key of r.photoKeys) blobs.push({ container: 'uploads', key });
      for (const d of deletableDesigns) for (const a of d.assets) blobs.push({ container: a.container as StorageContainer, key: a.storageKey });
      for (const u of deletable) blobs.push({ container: 'uploads', key: u.storageKey });

      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.cart.deleteMany({ where: { userId } });
      await tx.wishlist.deleteMany({ where: { userId } });
      await tx.review.deleteMany({ where: { userId } });
      await tx.address.deleteMany({ where: { userId } });
      if (deletableDesigns.length > 0) await tx.design.deleteMany({ where: { id: { in: deletableDesigns.map((d) => d.id) } } });
      if (deletable.length > 0) await tx.upload.deleteMany({ where: { id: { in: deletable.map((u) => u.id) } } });

      const audited = await tx.auditLog.count({ where: { actorId: userId } });
      const mode: AccountDeletionResult['mode'] = frozen.length > 0 || audited > 0 ? 'tombstone' : 'deleted';
      const summary: AccountDeletionResult = { mode, frozenUploadsRetained: frozen.length, uploadsDeleted: deletable.length, customDesignsDeleted: deletableDesigns.length };

      if (mode === 'tombstone') await this.tombstone(tx, userId);
      else await tx.user.delete({ where: { id: userId } });

      // No personal data in the audit row: ids and counts only.
      await this.audit.record({ actorId: opts.actorId, action: 'account.delete', subjectType: 'user', subjectId: userId, after: summary, ip: opts.ip }, tx);
      return summary;
    });

    for (const b of blobs) {
      await this.storage.delete(b.container, b.key).catch((e: unknown) => this.logger.warn(`account delete: blob ${b.container}/${b.key} not removed: ${String(e)}`));
    }
    return result;
  }

  private async tombstone(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const now = new Date();
    await tx.user.update({
      where: { id: userId },
      data: {
        email: tombstoneEmail(userId),
        name: null,
        passwordHash: null,
        emailVerifiedAt: null,
        role: 'customer',
        marketingGeneral: false,
        marketingKids: false,
        googleSub: null,
        appleSub: null,
        totpSecretEnc: null,
        totpEnabledAt: null,
        disabledAt: now,
        deletedAt: now,
      },
    });
  }
}
