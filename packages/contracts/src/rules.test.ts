import { describe, expect, it } from 'vitest';
import { canTransitionOrder, isRatingWritable, ratingMatchesAudience, roleRequiresTotp, validateSetting, SETTINGS, SETTING_KEYS, DESIGN_RATINGS } from './index';

describe('@bb/contracts rules', () => {
  it('only general and kids ratings are writable in the MVP', () => {
    expect(DESIGN_RATINGS.filter(isRatingWritable)).toEqual(['general', 'kids']);
  });

  it('kids rating iff kids audience', () => {
    expect(ratingMatchesAudience('kids', 'kids')).toBe(true);
    expect(ratingMatchesAudience('general', 'couples')).toBe(true);
    expect(ratingMatchesAudience('kids', 'couples')).toBe(false);
    expect(ratingMatchesAudience('general', 'kids')).toBe(false);
  });

  it('every staff role requires TOTP; customers do not (ADM-11)', () => {
    expect(roleRequiresTotp('customer')).toBe(false);
    for (const r of ['owner', 'content_manager', 'reviewer', 'moderator', 'support'] as const) expect(roleRequiresTotp(r)).toBe(true);
  });

  it('order state machine rejects illegal transitions (ORD-1)', () => {
    expect(canTransitionOrder('paid', 'in_production')).toBe(true);
    expect(canTransitionOrder('in_production', 'cancelled')).toBe(false); // ORD-3: cancel only before production
    expect(canTransitionOrder('refunded', 'paid')).toBe(false);
    expect(canTransitionOrder('paid', 'delivered')).toBe(true); // download-only orders
  });

  it('every setting default passes its own validation', () => {
    for (const key of SETTING_KEYS) expect(validateSetting(key, SETTINGS[key].default), key).toBeNull();
    expect(validateSetting('PAYMENTS_ENABLED', 'yes')).toBe('Must be on or off');
    expect(validateSetting('HOME_BANNER_TEXT', '<script>')).not.toBeNull();
  });
});
