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
const imagePath = (label: string, description: string) =>
  ({ type: 'text', default: '', pattern: '^(/[A-Za-z0-9._~/-]{0,200})?$', hint: 'A path starting with /, from the provider docs; empty = not configured', group: 'Image generation', label, description }) as const;
const imageModel = (label: string, description: string) =>
  ({ type: 'text', default: '', pattern: '^[A-Za-z0-9._/:@ \\[\\]-]{0,120}$', hint: 'A model ID from the provider catalog; empty = not configured', group: 'Image generation', label, description }) as const;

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
  FREE_SHIPPING_THRESHOLD_CENTS: count(CHECKOUT, 'Free standard shipping from (cents)', 'Per shipment, on its items subtotal (docs/pricing.md: $60). 0 turns free shipping off.', 6_000, 0, 1_000_000),
  DOWNLOAD_LINK_TTL_HOURS: count(DOWNLOADS, 'Download link lifetime (hours)', 'DIG-5: signed download links expire after this many hours.', 24, 1, 168),
  DOWNLOAD_LIMIT_PER_ITEM: count(DOWNLOADS, 'Downloads per item', 'DIG-5: default download limit; support can reset it per order.', 5, 1, 100),
  SIGNED_PREVIEW_TTL_SECONDS: count(ASSETS, 'Preview link lifetime (seconds)', 'Signed preview URLs expire after this long (PRD-review: 10 minutes).', 600, 60, 3600),
  UPLOAD_RETENTION_DAYS: count('Custom outlines', 'Keep uploaded photos (days)', 'Uploaded photos are deleted after this many days unless frozen for a report (ACC-4).', 30, 1, 365),
  CUSTOM_PRINT_FILE_RETENTION_DAYS: count('Custom outlines', 'Keep custom print files (days after delivery)', 'Print files and downloads rendered from a customer\'s custom outline are deleted this many days after delivery (claim window, flows/custom.md §3).', 90, 1, 365),
  CONVERSION_REGENERATIONS_PER_UPLOAD: count('Custom outlines', 'Regenerations per upload', 'PRD §6: regenerations are capped per upload.', 3, 0, 20),
  // ── admin-pipeline-engineer (M6/M7) ──
  LLM_MODEL: {
    type: 'text',
    default: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    pattern: '^[A-Za-z0-9._/:-]{1,120}$',
    hint: 'A Together AI model name, e.g. meta-llama/Llama-3.3-70B-Instruct-Turbo',
    group: 'Content pipeline',
    label: 'Language model',
    description: 'Together AI model used for brief expansion, design metadata and text checks (DECISIONS 2026-12-13).',
  },
  SEED_RUN_COST_CAP_CENTS: count('Content pipeline', 'Cost cap per seeding run (cents)', 'SEED-4: a run stops cleanly, saves progress and reports what remains once it would exceed this.', 5_000, 0, 10_000_000),
  REVIEW_BULK_SAMPLE_SIZE: count('Content pipeline', 'Bulk approval sample size', 'SEED-7: designs a reviewer checks one by one before "approve all that passed checks".', 10, 1, 100),
  PUBLISH_ON_APPROVAL: flag('Content pipeline', 'Publish on approval', 'Approved designs publish at once unless scheduled (PRD §18 step 10). Off keeps them approved until a content manager publishes.', true),
  LINE_WEIGHT_CPT_5X7: count('Line weight', 'Line weight at 5 x 7 (hundredths of a point)', 'Stroke width printed at 5 x 7 (DECISIONS: vector masters).', 100, 25, 600),
  LINE_WEIGHT_CPT_8X10: count('Line weight', 'Line weight at 8 x 10 (hundredths of a point)', 'Stroke width printed at 8 x 10.', 150, 25, 600),
  LINE_WEIGHT_CPT_11X14: count('Line weight', 'Line weight at 11 x 14 (hundredths of a point)', 'Stroke width printed at 11 x 14.', 200, 25, 600),
  LINE_WEIGHT_CPT_16X20: count('Line weight', 'Line weight at 16 x 20 (hundredths of a point)', 'Stroke width printed at 16 x 20.', 250, 25, 600),
  MIN_REGION_TENTHS_MM: count('Line weight', 'Smallest colourable region (tenths of a mm)', 'A size is not offered when its smallest closed region is narrower than this once printed.', 25, 5, 200),
  MIN_REGION_KIDS_TENTHS_MM: count('Line weight', 'Smallest colourable region, kids (tenths of a mm)', 'Same check for kids designs, which need bigger regions.', 50, 5, 200),
  // ── commerce-engineer (M3/M4/M8): docs/pricing.md values, ADM-6 price management ──
  CUSTOM_SURCHARGE_CENTS: count('Pricing', 'Custom design surcharge (cents)', 'Added per unit to every shipped custom photo outline (docs/pricing.md: $15).', 1_500, 0, 100_000),
  CUSTOM_DOWNLOAD_CENTS: count('Pricing', 'Custom download price (cents)', 'Download price for a custom photo outline at any size (docs/pricing.md: $14).', 1_400, 0, 100_000),
  GROUP_TIER1_COPIES: count('Group packs', 'Tier 1 from (copies)', 'CFG-7 volume discount on outline prints starts at this many copies (one line or a whole group pack).', 6, 2, 1000),
  GROUP_TIER1_PCT: count('Group packs', 'Tier 1 discount (%)', 'Discount on outline prints in tier 1.', 10, 0, 90),
  GROUP_TIER2_COPIES: count('Group packs', 'Tier 2 from (copies)', 'Tier 2 starts at this many copies.', 12, 2, 1000),
  GROUP_TIER2_PCT: count('Group packs', 'Tier 2 discount (%)', 'Discount on outline prints in tier 2.', 15, 0, 90),
  GROUP_TIER3_COPIES: count('Group packs', 'Tier 3 from (copies)', 'Tier 3 starts at this many copies.', 20, 2, 1000),
  GROUP_TIER3_PCT: count('Group packs', 'Tier 3 discount (%)', 'Discount on outline prints in tier 3.', 20, 0, 90),
  COPIES_PER_SUPPLY_SET: count('Group packs', 'Copies per supply set', 'Full kit: one supply set per this many copies, rounded up (docs/pricing.md: 2).', 2, 1, 50),
  KITS_ENABLED: flag(SWITCHES, "Kits", "BUN-1: curated couples and group kits, and the art-only build-your-own bundle.", true),
  BUNDLE_TIER1_DESIGNS: count("Kits", "Kit saving 1 from (designs)", "BUN-6: kits save on the art from this many different designs.", 2, 2, 20),
  BUNDLE_TIER1_PCT: count("Kits", "Kit saving 1 (%)", "BUN-6: saving on the art (prints or downloads) in tier 1.", 10, 0, 50),
  BUNDLE_TIER2_DESIGNS: count("Kits", "Kit saving 2 from (designs)", "Tier 2 starts at this many designs.", 4, 2, 20),
  BUNDLE_TIER2_PCT: count("Kits", "Kit saving 2 (%)", "Saving on the art in tier 2.", 15, 0, 50),
  BUNDLE_TIER3_DESIGNS: count("Kits", "Kit saving 3 from (designs)", "Tier 3 starts at this many designs.", 6, 2, 20),
  BUNDLE_TIER3_PCT: count("Kits", "Kit saving 3 (%)", "Saving on the art in tier 3.", 20, 0, 50),
  BUNDLE_MAX_DESIGNS: count("Kits", "Most designs in a kit", "BUN-5: the largest kit or build-your-own bundle.", 12, 2, 30),
  MAX_COPIES: count('Group packs', 'Most copies before the events form', 'CFG-7 / EC-CART-06: more copies than this (per line or group pack) goes to the "contact us for events" form.', 30, 2, 100),
  SHIPPING_STANDARD_CENTS: count(CHECKOUT, 'Standard shipping (cents)', 'Per shipment (docs/pricing.md: $6.95).', 695, 0, 100_000),
  SHIPPING_EXPEDITED_CENTS: count(CHECKOUT, 'Expedited shipping (cents)', 'Per shipment (docs/pricing.md: $14.95). Hidden when paints are in the shipment (FUL-8).', 1_495, 0, 100_000),
  SHIPPING_STANDARD_MIN_DAYS: count(CHECKOUT, 'Standard: fastest (business days)', 'FUL-6: delivery estimate including production.', 5, 1, 60),
  SHIPPING_STANDARD_MAX_DAYS: count(CHECKOUT, 'Standard: slowest (business days)', 'FUL-6: delivery estimate including production.', 8, 1, 60),
  SHIPPING_EXPEDITED_MIN_DAYS: count(CHECKOUT, 'Expedited: fastest (business days)', 'FUL-6: delivery estimate including production.', 3, 1, 60),
  SHIPPING_EXPEDITED_MAX_DAYS: count(CHECKOUT, 'Expedited: slowest (business days)', 'FUL-6: delivery estimate including production.', 4, 1, 60),
  FULFILMENT_MAX_SUBMIT_ATTEMPTS: count('Fulfilment', 'Partner submission attempts', 'FUL-2: after this many failed attempts a shipment goes to the dead-letter queue and support is alerted.', 5, 1, 20),
  // Image generation (DECISIONS "Image generation: Higgsfield first, Together AI as fallback"). Endpoint paths and
  // model IDs come from each provider's docs/catalog; empty = that provider is not configured for that job.
  IMAGE_PROVIDER_ORDER: {
    type: 'text',
    default: 'higgsfield,together',
    pattern: '^(higgsfield|together|placeholder)(,(higgsfield|together|placeholder)){0,2}$',
    hint: 'Comma-separated: higgsfield, together, placeholder',
    group: 'Image generation',
    label: 'Provider order',
    description: 'The first provider is tried first; on error, timeout, throttling, refusal or repeated quality rejects the next one is used.',
  },
  HIGGSFIELD_OUTLINE_ENDPOINT: imagePath('Higgsfield outline endpoint', 'Submit path for outline generation (candidates: Recraft V4.1, Z-Image Turbo, Ideogram 4.0, Qwen Image 3).'),
  HIGGSFIELD_OUTLINE_MODEL: imageModel('Higgsfield outline model', 'Model ID sent with outline jobs, if the endpoint needs one.'),
  HIGGSFIELD_COLOURED_ENDPOINT: imagePath('Higgsfield coloured-example endpoint', 'Submit path for coloured examples with a reference image (candidate: Qwen Image 3 edit).'),
  HIGGSFIELD_COLOURED_MODEL: imageModel('Higgsfield coloured-example model', 'Model ID sent with coloured-example jobs, if needed.'),
  TOGETHER_IMAGE_OUTLINE_MODEL: imageModel('Together outline model', 'Together images model for outlines (candidates: Qwen Image, FLUX.2 [dev]).'),
  TOGETHER_IMAGE_COLOURED_MODEL: imageModel('Together coloured-example model', 'Together images model for coloured examples (candidate: FLUX.1 Kontext [pro]).'),
  IMAGE_RETRY_BUDGET: count('Image generation', 'Attempts per provider', 'Tries on one provider (errors, throttling, quality rejects) before moving to the next.', 2, 1, 10),
  IMAGE_TIMEOUT_SECONDS: count('Image generation', 'Image job timeout (seconds)', 'An image job that has not finished by then counts as a timeout and falls back.', 300, 10, 3600),
  IMAGE_COST_MICROS_HIGGSFIELD: count('Image generation', 'Higgsfield cost per image (micro-dollars)', 'Used for the run cost cap and report (SEED-4). Placeholder until the owner confirms pricing.', 40_000, 0, 10_000_000),
  IMAGE_COST_MICROS_TOGETHER: count('Image generation', 'Together cost per image (micro-dollars)', 'Used for the run cost cap and report (SEED-4). Placeholder until the owner confirms pricing.', 25_000, 0, 10_000_000),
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
