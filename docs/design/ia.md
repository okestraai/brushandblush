# Information architecture

Covers the main store and the account area. Domain is a placeholder: `brushandblush.example`.
The Intimate collection, age gate and sister site are **out of the MVP** (DECISIONS 2026-12-13).
The data model keeps a `storefront` column that only takes `main`; nothing in this IA depends on it.

Requirement IDs in brackets.

---

## 1. Main store sitemap

```
/                                Home: Couples, Groups, Kids, Custom (coming soon) [STO-1]
├── /couples                     Collection listing (all couples categories) [CAT-1, STO-3]
│   └── /couples/:category       e.g. /couples/at-the-beach, /couples/date-night
├── /groups                      Merchandising landing (curated, not a collection) [PRD §4]
│   └── /groups/:occasion        e.g. /groups/bridal-shower, /groups/birthday, /groups/team-night
├── /kids                        Kids collection: kids nav variant, isolated listings [CAT-7, CFG-6]
│   └── /kids/:category          e.g. /kids/dinosaurs, /kids/space
├── /custom                      Phase 1: "coming soon" + email waitlist. Phase 2: upload flow [PRD §6]
├── /designs/:slug               Design page + configurator [CAT-4, STO-4, CFG-*, DIG-1]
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
│   └── /help/returns            Refund terms, made-to-order rules [ORD-5, DIG-9]
├── /legal/terms | /legal/privacy | /legal/licence | /legal/cookies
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
| Design | `size`, `medium`, `kit` (`outline_only` \| `full_kit` \| `download`), `format` (`solo` \| `duet` \| `shared`), `qty` | `/designs/sunset-pier-walk?size=11x14&medium=watercolour&kit=full_kit&format=shared` |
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
├── /account/designs             Custom designs (Phase 2) [ACC-2]
├── /account/preferences         Email preferences general / kids [ACC-5]
└── /account/privacy             Export my data, delete my account [ACC-4]
```

Guests reach a read-only order view from the confirmation email link (`/order/:number?t=<token>`)
and can claim it by creating an account with the same email [ACC-3].


---

## 3. Navigation (main)

### Mobile (390 px), primary

- **Top bar** (56 px, sticky): menu icon (left), wordmark (centre), search icon, cart icon with count (right).
- **Menu sheet** (left drawer): Couples, Groups, Kids, Custom (coming soon), then a divider, then Help,
  Account / Sign in.
- **Bottom action bar** on design, cart and checkout pages only: the primary action (Add to cart,
  Checkout, Pay) sits in the thumb zone, 56 px tall, with the live price beside it [STO-2].
- No bottom tab bar: the store is a short funnel, not an app; a tab bar would steal space from the
  sticky action bar.

### Desktop (≥ 1024 px)

- Header: wordmark left; Couples · Groups · Kids · Custom centre; search field, Account, Cart right.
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
| `configure` | Any configurator choice changes | `design_id`, `field` (`size`\|`medium`\|`kit`\|`format`\|`qty`), `value`, `price_cents` |
| `add_to_cart` | Item added | `design_id`, `size`, `medium`, `kit`, `format`, `qty`, `price_cents` |
| `begin_checkout` | Checkout page opens | `cart_value_cents`, `item_count`, `has_download`, `has_shipped` |
| `pay` | Payment confirmed by the client (server webhook remains truth) | `order_number`, `value_cents`, `payment_method_type` |

Supporting events: `search` / `search_no_results` (ANA-6), `filter_change`, `configure_blocked`
(user taps a disabled option: `field`, `value`, `reason_code`), `cart_dedup_prompt` / `cart_dedup_choice`,
`checkout_step_complete` (`step`), `payment_failed` (`reason`), `download_file`, `download_link_reissue`,
`sign_in` (`method`), `sign_up`, `sign_out`.

Privacy rules: Kids pages send events to first-party analytics only; no advertising pixel or
third-party tag loads there [ANA-4]. No event carries an email, address line or card data.
