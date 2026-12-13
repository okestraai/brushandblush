import { ADMIN_AREA_KEYS, areasForRole, canUseArea, BULK_SAMPLE_MAX_REJECTS } from './admin';

describe('ADM-1 role-scoped admin areas', () => {
  it('G-36 the owner cannot use the upload moderation area; only moderators can', () => {
    expect(canUseArea('owner', 'uploads')).toBe(false);
    expect(canUseArea('moderator', 'uploads')).toBe(true);
    for (const role of ['content_manager', 'reviewer', 'support', 'customer'] as const) expect(canUseArea(role, 'uploads')).toBe(false);
  });

  it('ADM-1 the owner sees every other area, including settings and the audit log', () => {
    expect(areasForRole('owner')).toEqual(ADMIN_AREA_KEYS.filter((a) => a !== 'uploads'));
  });

  it('ADM-1 each staff role sees only its own areas; customers see none', () => {
    expect(areasForRole('reviewer')).toEqual(['review', 'catalog', 'reviews']);
    expect(areasForRole('content_manager')).toEqual(['review', 'catalog', 'pipeline', 'prices']);
    expect(areasForRole('support')).toEqual(['orders']);
    expect(areasForRole('moderator')).toEqual(['uploads', 'reviews']);
    expect(areasForRole('customer')).toEqual([]);
  });

  it('CAT-10 customer review moderation is an area for the roles the reviews endpoints allow (moderator, reviewer)', () => {
    expect(canUseArea('moderator', 'reviews')).toBe(true);
    expect(canUseArea('reviewer', 'reviews')).toBe(true);
    expect(canUseArea('support', 'reviews')).toBe(false);
  });

  it('SEED-7 the bulk sample tolerates zero rejects', () => {
    expect(BULK_SAMPLE_MAX_REJECTS).toBe(0);
  });
});
