import { ADULT_RATINGS, type CollectionAudience, type DesignRating, type OrderStatus, type StaffRole, STAFF_ROLES, type UserRole } from './enums';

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

/**
 * PRD §12: a custom design (is_custom) is readable only by its owner and by moderators.
 * Catalog queries must also filter `isCustom = false`; this is the check for direct reads.
 */
export function canReadDesign(
  design: { isCustom: boolean; ownerUserId: string | null },
  viewer: { userId: string; role: UserRole } | null,
): boolean {
  if (!design.isCustom) return true;
  if (!viewer) return false;
  return viewer.userId === design.ownerUserId || viewer.role === 'moderator' || viewer.role === 'owner';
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
