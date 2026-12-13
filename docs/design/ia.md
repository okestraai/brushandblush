# Information architecture

Covers the main store and the account area. Domain is a placeholder: `brushandblush.example`.
The Intimate collection, age gate and sister site are **out of the MVP** (DECISIONS 2026-12-13).
The data model keeps a `storefront` column that only takes `main`; nothing in this IA depends on it.

Requirement IDs in brackets.

---

## 1. Main store sitemap

```
/                                Home: Couples, Groups, Kids, Custom (all live) [STO-1]
├── /couples                     Collection listing (all couples categories) [CAT-1, STO-3]
│   └── /couples/:category       e.g. /couples/at-the-beach, /couples/date-night
├── /groups                      Merchandising landing (curated, not a collection) [PRD §4]
│   ├── /groups/:occasion        e.g. /groups/bridal-shower, /groups/birthday, /groups/team-night
│   ├── /groups/pack             Group pack builder [CFG-7] (flows/group-pack.md)
│   └── /groups/events           Events enquiry form (over the head-count limit) [CFG-7, EC-CART-06]
├── /kids                        Kids collection: kids nav variant, isolated listings [CAT-7, CFG-6]
│   └── /kids/:category          e.g. /kids/dinosaurs, /kids/space
├── /custom                      Photo guide + start [PRD §6, CUS-*] (flows/custom.md). Waitlist only while CUSTOM_OUTLINES_ENABLED is off
│   ├── /custom/new              Choose photo, consent, upload (signed in) [CUS-1, MOD-12]
│   └── /custom/uploads/:id      Checking, refusal, in review, crop, detail, generating, variants (owner only) [MOD-8..13, CUS-2..6]
├── /designs/:slug               Design page + configurator + reviews + wishlist heart [CAT-4, STO-4, CFG-*, DIG-1, CAT-9, CAT-10]
│   └── /designs/:slug/reviews   All reviews for a design (paged) [CAT-10]
├── /wishlist                    Your wishlist, share link on/off (signed in) [CAT-9] (flows/reviews-and-wishlists.md)
├── /wishlist/shared/:token      Shared wishlist, read-only, noindex [CAT-9]
├── /search?q=                   Results scoped to main storefront [CAT-2]
├── /cart                        Cart [CHK-1, CFG-5]
├── /checkout                    Single-page stepped checkout [CHK-3..8]
├── /order/:number/confirmed     Confirmation (+ downloads) [DIG-4]
├── /orders/lookup               Guest order lookup by email + order number [ACC-3]
├── /session/:kitCode            QR session page from the kit insert [EXP-1]
├── /plan                        "Plan a date night" picker (P1) [STO-6]
├── /sign-in                     Email link, password, Google, Apple [ACC-1]
├── /sign-in/check-email         "We sent you a link" state
├── /auth/callback               Magic-link + OAuth landing (no UI beyond a spinner)
├── /account/...                 See section 2
├── /help                        FAQ hub
│   ├── /help/shipping           Delivery estimates, cut-offs [FUL-6]
│   ├── /help/downloads          Print guide, "actual size, no scaling" [DIG-3]
│   ├── /help/returns            Refund terms, made-to-order rules [ORD-5, DIG-9]
│   └── /help/photo-rules        What custom accepts and refuses [PRD §6]
├── /legal/terms | /legal/privacy | /legal/licence | /legal/cookies | /legal/takedown [MOD-16]
└── /404                         Not found (also served for any unknown or retired slug)
```

Notes

- **Design URL is collection-independent** (`/designs/:slug`) so a design can appear on `/couples` and
  `/groups` with one canonical URL. The breadcrumb and nav variant come from the design's collection.
  Kids designs use the same pattern; the page renders with the kids nav variant.
- **Retired / unpublished design:** 404 page with "similar designs" from the same category.
- **No adult routes exist in the MVP.** The API rejects adult ratings on write; any unknown slug gets the 404.

### Query parameters

| Page | Params | Example |
|---|---|---|
| Listing | `size`, `orientation`, `detailLevel`, `medium`, `pairing`, `ageBand` (kids), `sort` (`popular` \| `newest` \| `price_asc` \| `price_desc`), `page` | `/couples/at-the-beach?pairing=two_women&detailLevel=simple&sort=newest` |
| Design | `size`, `medium`, `kit` (`outline_only` \| `full_kit` \| `download`), `copies` (1–30; default 2 on Couples, 1 elsewhere) | `/designs/sunset-pier-walk?size=11x14&medium=watercolour&kit=full_kit&copies=2` |
| Search | `q`, plus listing filters | `/search?q=beach&size=8x10` |

Configurator state lives in the URL (replaceState, not pushState, so Back leaves the page) so a
configured kit is shareable and survives refresh. Multi-select filters repeat the key:
`?medium=watercolour&medium=acrylic`.

Param names and values are the `@bb/contracts` field names and enum values (`DesignListQuery`,
`ConfigSelection`), so the web app passes them through without a mapping layer: orientation
`portrait` | `landscape` | `square`; detailLevel `simple` | `medium` | `intricate`; pairing `woman_man` |
`two_women` | `two_men`; ageBand `age_3_5` | `age_6_8` | `age_9_12`. Size and medium values are the
slugs from the catalog (e.g. `8x10`, `watercolour`). Listing page size is 24 (`pageSize=24`, "Show more").

---

## 2. Account area (main store)

```
/account                         Overview: latest order, quick links
├── /account/orders              Order history list [ACC-2, ORD-1]
│   └── /account/orders/:number  Order detail: status timeline, tracking, cancel [ORD-3], report a problem [ORD-4], reorder (P1)
├── /account/downloads           All purchased files, reissue link, remaining downloads [DIG-4, DIG-5]
├── /account/addresses           Saved addresses
├── /account/designs             Custom outlines + uploads in progress [ACC-2, CUS-7, CUS-10]
│   └── /account/designs/:id     Private design page + configurator (owner only, noindex)
├── /account/reviews             My reviews with moderation status [CAT-10]
├── /account/preferences         Email preferences general / kids [ACC-5]
└── /account/privacy             Export my data, delete my account [ACC-4]
```

Guests reach a read-only order view from the confirmation email link (`/order/:number?t=<token>`)
and can claim it by creating an account with the same email [ACC-3].


---

## 3. Navigation (main)

### Mobile (390 px), primary

- **Top bar** (56 px, sticky): menu icon (left), wordmark (centre), search icon, cart icon with count (right).
- **Menu sheet** (left drawer): Couples, Groups, Kids, Custom, then a divider, then Wishlist, My designs (signed in),
  Help, Account / Sign in. Custom shows a "Coming soon" badge only while its feature switch is off.
- **Bottom action bar** on design, cart and checkout pages only: the primary action (Add to cart,
  Checkout, Pay) sits in the thumb zone, 56 px tall, with the live price beside it [STO-2].
- No bottom tab bar: the store is a short funnel, not an app; a tab bar would steal space from the
  sticky action bar.

### Desktop (≥ 1024 px)

- Header: wordmark left; Couples · Groups · Kids · Custom centre; search field, Wishlist (heart), Account, Cart right.
- Hovering a collection opens a category list (text only; no imagery for speed).
- Actions move from the bottom bar into the right-hand column of the design page.

### Footer

Help, Shipping, Returns, Download licence, Privacy, Terms, Cookie settings. The kids nav variant
(`/kids/*` and kids design pages) swaps the header illustration and links only to kids categories
in the collection menu, so no couples merchandising appears beside kids content [CAT-7].

### Breadcrumbs

Listing and design pages: `Couples / At the beach / Sunset pier walk`. Collapses to a single
"‹ At the beach" back link on mobile.

---

## 4. Deferred: Intimate (post-MVP)

Not built in the MVP. If Intimate returns, the earlier plan was a sister site on its own domain from the
same codebase (see `brand.md` "Deferred" and `deferred/age-gate.md`). Nothing in sections 1-3 needs to change
for that: the main store would at most gain one text link, which is not in the MVP.

---

## 5. Analytics event names (shared across flows)

ANA-1 funnel (exact names; engineers implement these and only add, never rename):

| Event | Fires when | Key properties |
|---|---|---|
| `view_collection` | Listing page renders results (also on filter change) | `storefront`, `collection`, `category`, `filters`, `sort`, `result_count` |
| `view_design` | Design page renders | `design_id`, `collection`, `category` |
| `configure` | Any configurator choice changes | `design_id`, `field` (`size`\|`medium`\|`kit`\|`copies`\|`supply_set`), `value`, `price_cents` |
| `add_to_cart` | Item added | `design_id`, `size`, `medium`, `kit`, `copies`, `price_cents` |
| `begin_checkout` | Checkout page opens | `cart_value_cents`, `item_count`, `has_download`, `has_shipped` |
| `pay` | Payment confirmed by the client (server webhook remains truth) | `order_number`, `value_cents`, `payment_method_type` |

Supporting events: `search` / `search_no_results` (ANA-6), `filter_change`, `configure_blocked`
(user taps a disabled option: `field`, `value`, `reason_code`), `cart_dedup_prompt` / `cart_dedup_choice`,
`checkout_step_complete` (`step`), `payment_failed` (`reason`), `download_file`, `download_link_reissue`,
`sign_in` (`method`), `sign_up`, `sign_out`.

Wave 2 events (PRD Phase 2 in the MVP; details in each flow file; to be appended to `AnalyticsEvent`):
- Custom ([flows/custom.md](flows/custom.md) §15): `custom_start`, `custom_file_selected`, `custom_file_rejected`,
  `custom_upload_complete`, `custom_scan_result`, `custom_crop_confirm`, `custom_detail_select`, `custom_generate`,
  `custom_preview_ready`, `custom_preview_failed`, `custom_regenerate`, `custom_variant_pick`, `custom_photo_delete`.
- Group pack ([flows/group-pack.md](flows/group-pack.md)): `group_pack_start`, `group_pack_headcount`, `group_pack_mode`,
  `group_pack_add_design`, `group_pack_events_redirect`, `events_enquiry_submit`; `add_to_cart` carries `line_type: group_pack`.
- Gifting / two addresses ([flows/gifting-and-two-addresses.md](flows/gifting-and-two-addresses.md)): `gift_toggle`,
  `gift_message_saved`, `split_shipping_toggle`, `split_shipping_assign`.
- Reviews / wishlists ([flows/reviews-and-wishlists.md](flows/reviews-and-wishlists.md)): `review_start`, `review_submit`,
  `review_photo_add`, `reviews_view_all`, `wishlist_add`, `wishlist_remove`, `wishlist_share_on`, `wishlist_share_off`,
  `wishlist_share_copy`, `view_shared_wishlist`.

Private pages (`/custom/uploads/*`, `/account/*`, `/wishlist`, `/wishlist/shared/:token`) are `noindex`, never in the sitemap, and
send no third-party tags.

Privacy rules: Kids pages send events to first-party analytics only; no advertising pixel or
third-party tag loads there [ANA-4]. No event carries an email, address line or card data.
