import { z } from 'zod';
import { CartLineType, CollectionAudience, InkProfile, KitType, OrderStatus, ShipmentStatus } from './enums';
import { AddOnPick, ConfigSelection } from './catalog';

/**
 * commerce lane (M3 configurator + pricing, M4 cart/checkout/orders/downloads, M8 fulfilment, Phase 2 group packs,
 * two-address shipping, gifting). Money is integer cents everywhere. Prices come from docs/pricing.md values stored
 * in the database / settings (ADM-6), never from the client: every total is recomputed server-side.
 */

export const COMMERCE_ROUTES = {
  quote: (designId: string) => `/api/designs/${encodeURIComponent(designId)}/quote`,
  cart: '/api/cart',
  cartItems: '/api/cart/items',
  /** Several lines in one write (the order builder: this scene plus "add another scene"); all or nothing. */
  cartItemsBulk: '/api/cart/items/bulk',
  /** What the cart would be with these lines added (server-priced, nothing saved): the order builder review step. */
  cartPreview: '/api/cart/preview',
  cartItem: (id: string) => `/api/cart/items/${encodeURIComponent(id)}`,
  cartPromo: '/api/cart/promo',
  cartSupplyChoices: '/api/cart/supply-choices',
  cartAcceptPrices: '/api/cart/accept-prices',
  groupPacks: '/api/cart/group-packs',
  /** BUN-1: add a kit (curated or build-your-own); see KIT_ROUTES. */
  kits: '/api/cart/bundles',
  eventEnquiries: '/api/events/enquiries',
  checkoutQuote: '/api/checkout/quote',
  checkoutSessions: '/api/checkout/sessions',
  /** Dev/test only (PAYMENT_DRIVER=mock): stands in for the hosted payment page. */
  mockPayment: (sessionId: string) => `/api/checkout/mock/${encodeURIComponent(sessionId)}`,
  paymentWebhook: (provider: string) => `/api/webhooks/payments/${encodeURIComponent(provider)}`,
  /** FUL-3: partner status events, HMAC-SHA256 of the raw body in `x-partner-signature`. */
  fulfilmentWebhook: '/api/webhooks/fulfilment',
  orderByPayment: (ref: string) => `/api/orders/by-payment/${encodeURIComponent(ref)}`,
  orders: '/api/orders',
  order: (number: string) => `/api/orders/${encodeURIComponent(number)}`,
  orderCancel: (number: string) => `/api/orders/${encodeURIComponent(number)}/cancel`,
  orderProblems: (number: string) => `/api/orders/${encodeURIComponent(number)}/problems`,
  orderDownloadsReissue: (number: string) => `/api/orders/${encodeURIComponent(number)}/downloads/reissue`,
  orderShipmentAddress: (number: string, shipmentId: string) =>
    `/api/orders/${encodeURIComponent(number)}/shipments/${encodeURIComponent(shipmentId)}/address`,
  myDownloads: '/api/downloads',
  downloadFile: (token: string) => `/api/downloads/file/${encodeURIComponent(token)}`,
  /** ADM-6 price management (owner / content manager). Settings-based prices use /api/admin/settings. */
  pricingAdmin: '/api/pricing/admin',
} as const;

// ─── Shared policy copy (shown before payment: DIG-8, DIG-9, ORD-5) ─────────────

export const POLICY_TEXT = {
  licence: 'Personal use: print as many copies as you like for yourself or your own event. No reselling or sharing the file.',
  downloads: "Downloads can't be refunded once opened, unless the file is faulty.",
  returns: "Made-to-order kits can't be returned unless something's wrong with them.",
  downloadAck: "I understand downloads can't be refunded once opened, unless the file is faulty.",
} as const;

// ─── Configurator quote (CFG-1..6, DIG-1) ──────────────────────────────────────

export const ConfigField = z.enum(['kitType', 'size', 'medium', 'supplySet', 'copies', 'addOns', 'extraSupplySets']);
export type ConfigField = z.infer<typeof ConfigField>;

/** Partial selection; missing fields take the design's defaults (purchase.md §1). Size/medium accept id or code. */
export const QuoteRequest = z.object({
  sizeId: z.string().max(64).optional(),
  mediumId: z.string().max(64).nullable().optional(),
  kitType: KitType.optional(),
  supplySet: z.union([z.literal(12), z.literal(24)]).nullable().optional(),
  copies: z.number().int().min(1).max(1000).optional(),
  addOnIds: z.array(z.string().max(64)).max(20).optional(),
  /** Extras with quantities; wins over `addOnIds` for the same id. */
  addOns: z.array(AddOnPick).max(20).optional(),
  extraSupplySets: z.number().int().min(0).max(10).optional(),
  /** The field the customer just changed: it wins; other fields move to the nearest valid value (§3.3). */
  touched: ConfigField.optional(),
});
export type QuoteRequest = z.infer<typeof QuoteRequest>;

export const QuoteOption = z.object({
  value: z.string(),
  label: z.string(),
  allowed: z.boolean(),
  /** Plain words, <= 60 chars, shown verbatim (CFG-2). Null when allowed. */
  reason: z.string().nullable(),
  reasonCode: z.string().nullable(),
  /** Price for this option with the rest of the selection unchanged (kit cards, supply sets, add-ons). */
  priceCents: z.number().int().nullable(),
  meta: z.string().nullable(),
});
export type QuoteOption = z.infer<typeof QuoteOption>;

export const QuoteAdjustment = z.object({
  field: ConfigField,
  from: z.string().nullable(),
  to: z.string().nullable(),
  reasonCode: z.string(),
  /** e.g. "Size changed to 8 x 10: Acrylic comes on canvas, from 8 x 10 up". */
  message: z.string(),
});
export type QuoteAdjustment = z.infer<typeof QuoteAdjustment>;

export const PriceBreakdownLine = z.object({ label: z.string(), cents: z.number().int() });
export type PriceBreakdownLine = z.infer<typeof PriceBreakdownLine>;

/** Supplies & extras step: one extra the customer can add, with its server price and limits. */
export const AddOnQuoteOption = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  /** frame = fits the chosen print size only; extra = anything else (brush set, apron, table cover). */
  group: z.enum(['frame', 'extra']),
  unitPriceCents: z.number().int(),
  /** Chosen quantity in the current selection (0 = not chosen). */
  qty: z.number().int(),
  /** Most the line can take: frames one per copy; others ADD_ON_MAX_QTY; never more than in stock. */
  maxQty: z.number().int(),
  allowed: z.boolean(),
  /** e.g. "Sold out right now". Null when allowed. */
  reason: z.string().nullable(),
  reasonCode: z.string().nullable(),
  /** unitPriceCents x qty. */
  lineCents: z.number().int(),
});
export type AddOnQuoteOption = z.infer<typeof AddOnQuoteOption>;

/** Full kit only: more supply sets of the chosen medium and set size, on top of the included ones. */
export const ExtraSupplySetOption = z.object({
  supplyName: z.string(),
  setSize: z.number().int(),
  unitPriceCents: z.number().int(),
  count: z.number().int(),
  maxCount: z.number().int(),
  allowed: z.boolean(),
  reason: z.string().nullable(),
  reasonCode: z.string().nullable(),
});
export type ExtraSupplySetOption = z.infer<typeof ExtraSupplySetOption>;

export const QuoteResponse = z.object({
  designId: z.string(),
  audience: CollectionAudience.nullable(),
  selection: ConfigSelection,
  adjustments: z.array(QuoteAdjustment),
  unitPriceCents: z.number().int(),
  totalCents: z.number().int(),
  /** Side-by-side delivery cards (DIG-1): price per kit type for the current size/copies; null = unavailable. */
  kitPrices: z.object({ outline_only: z.number().int().nullable(), full_kit: z.number().int().nullable(), download: z.number().int().nullable() }),
  options: z.object({
    kitType: z.array(QuoteOption),
    size: z.array(QuoteOption),
    medium: z.array(QuoteOption),
    supplySet: z.array(QuoteOption),
    addOns: z.array(QuoteOption),
  }),
  /** CFG-1: the surface the medium sets, and its ink note. For downloads, `line` says what to print on. */
  surface: z.object({ label: z.string(), inkProfile: InkProfile.nullable(), inkNote: z.string().nullable(), line: z.string() }),
  /** CFG-4 / DIG-3: what comes with it. */
  includes: z.array(z.string()),
  breakdown: z.array(PriceBreakdownLine),
  /** CFG-7: copies above this go to the events form. */
  maxCopies: z.number().int(),
  /** CFG-7 volume tier applied at this many copies (0 = none). */
  volumeDiscountPct: z.number().int(),
  /** 11 x 14 and 16 x 20: "One large sheet can be shared." */
  sizeHint: z.string().nullable(),
  /** ux-designer contract (purchase.md §3.1a): copy pricing for the stepper. */
  firstCopyCents: z.number().int(),
  additionalCopyCents: z.number().int(),
  /** Volume tier reached at the current copies, and the next one (group-pack.md). */
  volumeTier: z.object({ pct: z.number().int(), from: z.number().int(), to: z.number().int().nullable() }).nullable(),
  nextTier: z.object({ pct: z.number().int(), from: z.number().int() }).nullable(),
  /** Supply sets packed for a Full kit (one per COPIES_PER_SUPPLY_SET copies); 0 otherwise. */
  supplySetCount: z.number().int(),
  /** Custom designs only ($15 by default); 0 otherwise. Downloads of custom designs use the custom download price. */
  customSurchargeCents: z.number().int(),
  /**
   * Supplies & extras step (commerce, 2026-12-13). `addOns` lists only what this design can take at this size
   * (the matching frame, kids-safe only for kids designs); empty for downloads. `extraSupplySet` is null unless Full kit.
   */
  extras: z.object({ addOns: z.array(AddOnQuoteOption), extraSupplySet: ExtraSupplySetOption.nullable(), extrasCents: z.number().int() }),
});
export type QuoteResponse = z.infer<typeof QuoteResponse>;

// ─── Cart (CHK-1, CHK-5, CHK-8, CFG-5, CFG-7, CFG-8) ────────────────────────────

export interface CartLineAddOn {
  id: string;
  sku: string;
  name: string;
  qty: number;
  unitPriceCents: number;
  totalCents: number;
  /** Frames only: the size the frame fits. */
  fitsSizeLabel: string | null;
}

export const CartLineStatus = z.enum(['ok', 'retired', 'supply_sold_out', 'price_changed', 'unavailable']);
export type CartLineStatus = z.infer<typeof CartLineStatus>;

export interface CartLine {
  id: string;
  lineType: CartLineType;
  parentId: string | null;
  headCount: number | null;
  /** CFG-8: 0 = first address, 1 = second. Ignored for downloads. */
  destination: number;
  designId: string;
  designSlug: string;
  designTitle: string;
  /** Catalog designs: the public watermarked preview path. Custom designs: a short-lived signed URL, owner only. */
  thumbnailUrl: string | null;
  audience: CollectionAudience;
  isCustom: boolean;
  sizeId: string;
  sizeCode: string;
  sizeLabel: string;
  mediumId: string | null;
  mediumName: string | null;
  kitType: KitType;
  supplySet: 12 | 24 | null;
  copies: number;
  addOnIds: string[];
  /** Extras on this line with their current server prices (commerce, 2026-12-13). */
  addOns: CartLineAddOn[];
  /** Full kit: supply sets on top of the included ones. */
  extraSupplySets: number;
  /** Current server price breakdown for the line (same labels as the quote). Empty for group-pack parents. */
  breakdown: PriceBreakdownLine[];
  /** Cart preview only: this line is new (or changed) in the preview and not saved yet. */
  draft: boolean;
  /** Current server price for the whole line (all copies). */
  lineTotalCents: number;
  /** Line price when added / last accepted, set only when it differs (CHK-8, EC-CART-03). */
  previousLineTotalCents: number | null;
  status: CartLineStatus;
  statusMessage: string | null;
  /** EC-CART-01: what the customer can switch to when a supply set sells out. */
  alternatives: { supplySets: Array<12 | 24>; outlineOnly: boolean } | null;
  /** CHK-5 / EC-CART-05: null when no promo is applied. */
  promoEligible: boolean | null;
  /** CFG-5: this kit shares one supply set with the other kits of its medium. */
  sharesSupplySet: boolean;
  /** BUN-1: kit and group-pack lines from a curated kit (slug null for a build-your-own bundle). */
  kit: { id: string | null; slug: string | null; name: string } | null;
  /** BUN-6: kit parent lines: what the kit saves against buying its designs one by one. */
  kitSavingCents?: number;
  children: CartLine[];
}

export const SupplyChoice = z.enum(['share', 'each']);
export type SupplyChoice = z.infer<typeof SupplyChoice>;

export interface SupplyPrompt {
  mediumId: string;
  mediumName: string;
  kitCount: number;
  /** null = unanswered = one set per kit, exactly what was added. */
  choice: SupplyChoice | null;
  savingCents: number;
}

export interface CartPromo {
  code: string;
  status: 'applied' | 'partial' | 'invalid';
  message: string;
  discountCents: number;
  freeShipping: boolean;
}

export interface CartTotals {
  subtotalCents: number;
  discountCents: number;
  supplySavingCents: number;
  /** Subtotal - discounts, before shipping and tax. */
  totalBeforeShippingCents: number;
  shippedSubtotalCents: number;
  downloadSubtotalCents: number;
}

export interface CartDto {
  id: string | null;
  lines: CartLine[];
  supplyPrompts: SupplyPrompt[];
  promo: CartPromo | null;
  totals: CartTotals;
  itemCount: number;
  hasShipped: boolean;
  hasDownload: boolean;
  /** Retired / sold-out / unavailable lines block checkout until resolved. */
  checkoutBlocked: boolean;
  blockers: string[];
  maxCopies: number;
  /** Guest items were merged into the account cart on this request (toast). */
  merged: boolean;
  updatedAt: string | null;
}

export const AddCartItemRequest = ConfigSelection.extend({
  destination: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type AddCartItemRequest = z.infer<typeof AddCartItemRequest>;

const SupplyAnswers = z.array(z.object({ mediumId: z.string().max(64), choice: z.enum(['share', 'each']) })).max(10).default([]);

/** Bulk add (order builder): every line is checked first, then all are written in one transaction. */
export const AddCartItemsRequest = z.object({
  lines: z.array(AddCartItemRequest).min(1).max(10),
  /** CFG-5 answers given on the review step, applied after the lines are added. */
  supplyChoices: SupplyAnswers,
});
export type AddCartItemsRequest = z.infer<typeof AddCartItemsRequest>;

/** Server-priced preview of the cart with these lines added (nothing is saved). Same merge rules as adding. */
export const CartPreviewRequest = z.object({ lines: z.array(AddCartItemRequest).min(1).max(10), supplyChoices: SupplyAnswers });
export type CartPreviewRequest = z.infer<typeof CartPreviewRequest>;

export const UpdateCartItemRequest = z
  .object({
    copies: z.number().int().min(1).max(1000).optional(),
    supplySet: z.union([z.literal(12), z.literal(24)]).nullable().optional(),
    kitType: KitType.optional(),
    destination: z.union([z.literal(0), z.literal(1)]).optional(),
    /** Replaces the line's extras (send [] to remove them all). */
    addOns: z.array(AddOnPick).max(20).optional(),
    extraSupplySets: z.number().int().min(0).max(10).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type UpdateCartItemRequest = z.infer<typeof UpdateCartItemRequest>;

export const ApplyPromoRequest = z.object({ code: z.string().trim().min(1).max(40) });
export const SupplyChoiceRequest = z.object({ mediumId: z.string().max(64), choice: SupplyChoice.nullable() });

/** CFG-7: head count, one design for all or a mix (copies add up to the head count), shared supplies sized to it. */
export const GroupPackRequest = z.object({
  headCount: z.number().int().min(2).max(1000),
  sizeId: z.string().max(64),
  mediumId: z.string().max(64),
  kitType: z.enum(['outline_only', 'full_kit']),
  supplySet: z.union([z.literal(12), z.literal(24)]).nullable().default(null),
  designs: z.array(z.object({ designId: z.string().max(64), copies: z.number().int().min(1).max(1000) })).min(1).max(10),
  destination: z.union([z.literal(0), z.literal(1)]).default(0),
});
export type GroupPackRequest = z.infer<typeof GroupPackRequest>;

export const EventEnquiryRequest = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  headCount: z.number().int().min(1).max(10_000),
  eventDate: z.string().date().optional(),
  designId: z.string().max(64).optional(),
  message: z.string().max(2000).default(''),
});
export type EventEnquiryRequest = z.infer<typeof EventEnquiryRequest>;

// ─── Checkout (CHK-3..8, CHK-10, CFG-8, FUL-6..8, DIG-6) ────────────────────────

export const AddressInput = z.object({
  name: z.string().trim().min(1).max(120),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  region: z.string().trim().min(1).max(60),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().length(2).default('US'),
  phone: z.string().trim().max(40).optional(),
});
export type AddressInput = z.infer<typeof AddressInput>;

export const ShippingMethodCode = z.enum(['standard', 'expedited']);
export type ShippingMethodCode = z.infer<typeof ShippingMethodCode>;

export const GiftOptions = z.object({
  /** CHK-10: printed on the message card. Plain text. */
  message: z.string().trim().max(250).default(''),
  /** Packing slip without prices (always true for gifts unless the buyer turns it off). */
  hidePrices: z.boolean().default(true),
});

export const CheckoutDestinationInput = z.object({
  address: AddressInput,
  methodCode: ShippingMethodCode.optional(),
  gift: GiftOptions.nullable().optional(),
  /** EC-CHK-04: keep the address as entered despite a suggestion (one override). */
  acceptUnverifiedAddress: z.boolean().default(false),
});
export type CheckoutDestinationInput = z.infer<typeof CheckoutDestinationInput>;

export const CheckoutQuoteRequest = z.object({
  email: z.string().trim().email().max(200).optional(),
  destinations: z.array(CheckoutDestinationInput).max(2).default([]),
});
export type CheckoutQuoteRequest = z.infer<typeof CheckoutQuoteRequest>;

export const CreateCheckoutRequest = CheckoutQuoteRequest.extend({
  email: z.string().trim().email().max(200),
  /** CHK-8: the total the customer saw. A different server total returns 409 `price_changed`. */
  expectedTotalCents: z.number().int().min(0),
  acceptDownloadTerms: z.boolean().default(false),
});
export type CreateCheckoutRequest = z.infer<typeof CreateCheckoutRequest>;

export interface AddressCheck {
  status: 'ok' | 'suggested' | 'invalid' | 'unsupported';
  message: string | null;
  suggestion: AddressInput | null;
  poBoxOrMilitary: boolean;
}

export interface ShippingMethodOption {
  code: ShippingMethodCode;
  label: string;
  amountCents: number;
  /** FUL-6: business days including production, and the calendar dates they mean. */
  minDays: number;
  maxDays: number;
  arrivesFrom: string;
  arrivesBy: string;
  available: boolean;
  reason: string | null;
}

export interface CheckoutDestinationQuote {
  index: number;
  addressCheck: AddressCheck;
  methods: ShippingMethodOption[];
  selectedMethod: ShippingMethodCode | null;
  shippingCents: number;
  itemsSubtotalCents: number;
  note: string | null;
}

export interface CheckoutQuoteResponse {
  cart: CartDto;
  needsShipping: boolean;
  destinationsNeeded: number;
  destinations: CheckoutDestinationQuote[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  /** CHK-4: tax and shipping are known, so Pay can be enabled. */
  ready: boolean;
  problems: string[];
  requiresDownloadAck: boolean;
  paymentsEnabled: boolean;
  giftingEnabled: boolean;
  twoAddressEnabled: boolean;
}

export interface PriceChange {
  lineId: string;
  title: string;
  fromCents: number | null;
  toCents: number | null;
  message: string;
}

export interface CreateCheckoutResponse {
  sessionId: string;
  redirectUrl: string;
  totalCents: number;
}

// ─── Orders (ORD-1..5), downloads (DIG-1..11) ──────────────────────────────────

export interface DownloadFileDto {
  orderItemId: string;
  title: string;
  sizeLabel: string;
  /** pending | rendering | ready | failed */
  fileStatus: string;
  limit: number;
  remaining: number;
  limitReached: boolean;
  pdfUrl: string | null;
  pngUrl: string | null;
  expiresAt: string | null;
}

export interface OrderItemDto {
  id: string;
  lineType: CartLineType;
  parentId: string | null;
  designId: string | null;
  designTitle: string;
  sizeLabel: string;
  mediumName: string | null;
  kitType: KitType;
  copies: number;
  lineTotalCents: number;
  /** Extras snapshot (commerce, 2026-12-13). */
  addOns: Array<{ name: string; qty: number }>;
  extraSupplySets: number;
  /** BUN-1: the kit this line came from (snapshot), on parent and child lines. */
  kitName: string | null;
}

export interface ShipmentDto {
  id: string;
  destination: number;
  status: ShipmentStatus;
  methodCode: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  address: AddressInput | null;
  isGift: boolean;
  problemReason: string | null;
}

export interface OrderDto {
  number: string;
  status: OrderStatus;
  email: string;
  createdAt: string;
  items: OrderItemDto[];
  shipments: ShipmentDto[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  isGift: boolean;
  /** ORD-3: until the order enters production. */
  canCancel: boolean;
  timeline: Array<{ from: OrderStatus | null; to: OrderStatus; at: string; reason: string | null }>;
  downloads: DownloadFileDto[];
}

export interface OrderByPaymentResponse {
  /** pending until the webhook creates the order (CHK-7); failed if the payment failed. */
  status: 'pending' | 'ready' | 'failed';
  order: OrderDto | null;
  /** Guest order-view link token, returned once to the browser that paid (ACC-3). */
  viewToken: string | null;
}

export const ProblemKind = z.enum(['damaged', 'misprinted', 'missing_items', 'faulty_file']);
export const ProblemReportRequest = z.object({
  kind: ProblemKind,
  description: z.string().trim().max(2000).default(''),
  /** Up to 4 photos as base64 (JPEG, PNG or WebP, sniffed from content, <= 3 MB each). */
  photos: z.array(z.object({ dataBase64: z.string().max(4_200_000) })).max(4).default([]),
});
export type ProblemReportRequest = z.infer<typeof ProblemReportRequest>;

export const ResolveProblemRequest = z.object({ outcome: z.enum(['reprint', 'refund']), note: z.string().max(500).optional() });

export const ShipmentAddressRequest = z.object({ address: AddressInput });

// ─── Fulfilment partner (FUL-1..9) ─────────────────────────────────────────────

export const PartnerStatus = z.enum(['submitted', 'in_production', 'shipped', 'delivered', 'problem', 'cancelled']);

/** FUL-3: the body the partner POSTs (HMAC-SHA256 hex of the raw body in `x-partner-signature`). */
export const PartnerStatusWebhook = z.object({
  eventId: z.string().min(1).max(200),
  partnerRef: z.string().min(1).max(200),
  status: PartnerStatus,
  carrier: z.string().max(60).optional(),
  trackingNumber: z.string().max(100).optional(),
  /** e.g. `print_file_rejected` (EC-FUL-01), `content_refused` (EC-FUL-02), `address_undeliverable` (EC-FUL-06). */
  reason: z.string().max(200).optional(),
});
export type PartnerStatusWebhook = z.infer<typeof PartnerStatusWebhook>;

/**
 * FUL-1 / DIG-2 render request to apps/imaging (ImagingJob task `render_master`, these as `params`).
 * DECISIONS "Every outline master is a vector": render the SVG master at the exact size; the PDF keeps vector
 * paths, the PNG is rasterised from the vector at `dpi`. Bleed is added around the vector; line weight is per size.
 */
export const RenderFileParams = z.object({
  purpose: z.enum(['print', 'download']),
  orderNumber: z.string(),
  orderItemId: z.string(),
  widthIn: z.number().positive(),
  heightIn: z.number().positive(),
  bleedIn: z.number().min(0),
  dpi: z.number().int().positive(),
  lineWeightPt: z.number().positive(),
  inkProfile: InkProfile,
  outputContainer: z.literal('print-files'),
  pdfKey: z.string(),
  pngKey: z.string(),
  /** DIG-11 (P0 for now): visible footer ID + PDF metadata. Invisible marking is P1. */
  footerText: z.string(),
  metadata: z.object({ title: z.string(), subject: z.string(), keywords: z.array(z.string()), licence: z.string() }),
  /** DIG-3: add the colour guide and print guide pages (downloads only). */
  includeGuides: z.boolean(),
  /** DIG-3 guide page text (colour guide + print guide), rendered when `includeGuides`. */
  guideLines: z.array(z.string().max(500)).max(60).default([]),
});
export type RenderFileParams = z.infer<typeof RenderFileParams>;
