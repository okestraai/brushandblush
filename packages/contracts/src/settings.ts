/**
 * Feature switches and admin-tunable settings, modelled on DocuIntelli's `settingsRegistry`.
 *
 * Every setting has a type, range and default. The default is what the app uses while the setting has
 * no row in `app_settings` for that storefront, so adding a key changes nothing until an admin sets it.
 * Values are stored per storefront (only `main` in the MVP). Secrets never belong here: they stay in the
 * environment (`@bb/config`), so a stolen admin account or a database copy cannot expose them.
 */

export type SettingValue = number | boolean | string;

interface BaseSetting {
  label: string;
  description: string;
  group: string;
}

export type SettingDefinition = BaseSetting &
  (
    | { type: 'integer'; default: number; min: number; max: number }
    | { type: 'boolean'; default: boolean }
    | { type: 'text'; default: string; pattern: string; hint: string }
  );

const SWITCHES = 'Feature switches';
const CHECKOUT = 'Checkout';
const DOWNLOADS = 'Downloads';
const ASSETS = 'Assets';
const ACCOUNTS = 'Accounts';
const MERCH = 'Merchandising';

const count = (group: string, label: string, description: string, value: number, min: number, max: number) =>
  ({ type: 'integer', default: value, min, max, group, label, description }) as const;
const flag = (group: string, label: string, description: string, value: boolean) =>
  ({ type: 'boolean', default: value, group, label, description }) as const;

export const SETTINGS = {
  PAYMENTS_ENABLED: flag(SWITCHES, 'Payments', 'Kill switch: off stops every new checkout on this storefront.', true),
  CUSTOM_OUTLINES_ENABLED: flag(
    SWITCHES,
    'Custom photo outlines',
    'Off until the upload scanning, CSAM hash matching and reporting procedure are live (MOD-8..10, DECISIONS 2026-12-13).',
    false,
  ),
  REVIEWS_ENABLED: flag(SWITCHES, 'Reviews', 'CAT-10: customers can submit reviews (moderated before display).', true),
  WISHLISTS_ENABLED: flag(SWITCHES, 'Wishlists', 'CAT-9: wishlists and shared wishlist links.', true),
  GROUP_PACKS_ENABLED: flag(SWITCHES, 'Group packs', 'CFG-7: group pack builder.', true),
  TWO_ADDRESS_SHIPPING_ENABLED: flag(SWITCHES, 'Ship to two addresses', 'CFG-8: split one order across two addresses.', true),
  GIFTING_ENABLED: flag(SWITCHES, 'Gift options', 'CHK-10: gift message and no prices on the packing slip.', true),
  GUEST_CHECKOUT_ENABLED: flag(SWITCHES, 'Guest checkout', 'Allow checkout without an account.', true),
  MAGIC_LINK_ENABLED: flag(ACCOUNTS, 'Email sign-in links', 'Offer one-time sign-in links by email (ACC-1).', true),
  SIGNUPS_ENABLED: flag(ACCOUNTS, 'New accounts', 'Allow new customer accounts.', true),
  FULFILMENT_SUBMISSION_ENABLED: flag(SWITCHES, 'Send orders to the print partner', 'Off holds new shipped orders before partner submission.', true),
  CART_GUEST_TTL_DAYS: count(CHECKOUT, 'Guest cart lifetime (days)', 'CHK-1: guest carts persist by cookie for this many days.', 30, 1, 365),
  FREE_SHIPPING_THRESHOLD_CENTS: count(CHECKOUT, 'Free shipping from (cents)', '0 turns free shipping off.', 0, 0, 1_000_000),
  DOWNLOAD_LINK_TTL_HOURS: count(DOWNLOADS, 'Download link lifetime (hours)', 'DIG-5: signed download links expire after this many hours.', 24, 1, 168),
  DOWNLOAD_LIMIT_PER_ITEM: count(DOWNLOADS, 'Downloads per item', 'DIG-5: default download limit; support can reset it per order.', 5, 1, 100),
  SIGNED_PREVIEW_TTL_SECONDS: count(ASSETS, 'Preview link lifetime (seconds)', 'Signed preview URLs expire after this long (PRD-review: 10 minutes).', 600, 60, 3600),
  UPLOAD_RETENTION_DAYS: count('Custom outlines', 'Keep uploaded photos (days)', 'Uploaded photos are deleted after this many days unless frozen for a report (ACC-4).', 30, 1, 365),
  CONVERSION_REGENERATIONS_PER_UPLOAD: count('Custom outlines', 'Regenerations per upload', 'PRD §6: regenerations are capped per upload.', 3, 0, 20),
  HOME_BANNER_TEXT: {
    type: 'text',
    default: '',
    pattern: '^[^<>]{0,200}$',
    hint: 'Plain text, up to 200 characters',
    group: MERCH,
    label: 'Home page banner',
    description: 'Optional order-by cutoff or announcement banner. Empty hides it.',
  },
} as const satisfies Record<string, SettingDefinition>;

export type SettingKey = keyof typeof SETTINGS;
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export type SettingValueOf<K extends SettingKey> = (typeof SETTINGS)[K]['default'] extends boolean
  ? boolean
  : (typeof SETTINGS)[K]['default'] extends number
    ? number
    : string;

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTINGS, key);
}

/** Why this value is not allowed for this setting, or null when it is fine. */
export function validateSetting(key: SettingKey, value: unknown): string | null {
  const def = SETTINGS[key] as SettingDefinition;
  if (def.type === 'boolean') return typeof value === 'boolean' ? null : 'Must be on or off';
  if (def.type === 'text') {
    if (typeof value !== 'string' || value.length > 500) return def.hint;
    return new RegExp(def.pattern).test(value) ? null : def.hint;
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) return 'Must be a whole number';
  if (value < def.min || value > def.max) return `Must be between ${def.min} and ${def.max}`;
  return null;
}
