import { ADULT_RATINGS, type CollectionAudience, type DesignRating, type DesignStatus, type OrderStatus, type StaffRole, STAFF_ROLES, type UserRole } from './enums';

export function isAdultRating(rating: DesignRating): boolean {
  return (ADULT_RATINGS as readonly string[]).includes(rating);
}

/**
 * DECISIONS 2026-12-13: Intimate is out of the MVP, so no adult rating may be written anywhere.
 * Enforced three times: this function (API DesignIntegrityService), CHECK `designs_no_adult_rating_mvp`
 * on designs and CHECK `order_items_no_adult_rating_mvp` on order snapshots. It also keeps PAY-3
 * ("no adult-rated item can ever reach a Stripe charge") true by construction.
 */
export function isRatingWritable(rating: DesignRating): boolean {
  return !isAdultRating(rating);
}

/** Kids separation: a design is rated `kids` if and only if it sits in a kids collection. */
export function ratingMatchesAudience(rating: DesignRating, audience: CollectionAudience): boolean {
  return (rating === 'kids') === (audience === 'kids');
}

/** Fields `canReadDesign` looks at. Select the timestamps too: an unselected one counts as "not set". */
export interface DesignReadSubject {
  isCustom: boolean;
  ownerUserId: string | null;
  /** A DesignStatus value (typed loosely so Prisma rows and DTOs both fit). */
  status: DesignStatus | (string & {});
  storefront?: string;
  rating?: DesignRating;
  publishedAt?: Date | string | null;
  scheduledAt?: Date | string | null;
  retiredAt?: Date | string | null;
}

const isPast = (t: Date | string | null | undefined, now: Date): boolean => t == null || new Date(t).getTime() <= now.getTime();

/**
 * The shopper read rule for one design (CAT-1, MOD-3, CUS-7; M1-F10). Same rule as the catalog's
 * `publicDesignWhere` (apps/api/src/catalog/visibility.ts), for direct reads by id:
 *  - catalog design: storefront main, status `published`, published_at / scheduled_at not in the future, not retired,
 *    no adult rating. Draft, in-review, approved-unpublished, scheduled and retired designs are unreadable to everyone
 *    here; staff see them only through `@Roles` admin routes.
 *  - custom design (PRD §12): its owner and moderators only, any status except retired for the owner. The store-owner
 *    role gets no special access to customers' photos (QA M2-F04, prd-gaps G-36). Callers check TOTP for moderators.
 */
export function canReadDesign(design: DesignReadSubject, viewer: { userId: string; role: UserRole } | null, now: Date = new Date()): boolean {
  if (design.isCustom) {
    if (!viewer) return false;
    if (viewer.role === 'moderator') return true;
    return viewer.userId === design.ownerUserId && design.ownerUserId !== null && design.status !== 'retired';
  }
  if (design.storefront !== undefined && design.storefront !== 'main') return false;
  if (design.rating !== undefined && isAdultRating(design.rating)) return false;
  return design.status === 'published' && design.retiredAt == null && isPast(design.publishedAt, now) && isPast(design.scheduledAt, now);
}

export function isStaffRole(role: UserRole): role is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

/** ADM-11: every staff role must pass TOTP before reaching any admin route. */
export function roleRequiresTotp(role: UserRole): boolean {
  return isStaffRole(role);
}

/**
 * ORD-1 state machine (PRD §12 "rejects illegal transitions"). Orders are created in `paid`
 * (CHK-7). `paid -> delivered` covers download-only orders (DIG-6). Commerce owns the service; this
 * table is the contract.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  paid: ['in_production', 'delivered', 'cancelled', 'on_hold', 'refunded'],
  on_hold: ['paid', 'in_production', 'cancelled', 'refunded'],
  in_production: ['shipped', 'on_hold', 'refunded'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Money is integer cents everywhere. */
export type Cents = number;
export function formatCents(cents: Cents, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}
