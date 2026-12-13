# Flow: purchase

Land → design page → configure → cart → checkout → confirmation.

**Goal:** a couple on a phone goes from landing to a paid order in **under 5 minutes** (PRD §1 goal 1).
**Success measure:** median time from first `view_design` to `pay` < 5:00 on mobile; drop-off per step
from the ANA-1 funnel (`view_collection` → `view_design` → `configure` → `add_to_cart` →
`begin_checkout` → `pay`).

**Entry points:** home collection cards; collection/category listing; search; shared design URL with
configuration in the query (`/designs/:slug?size=…`); seasonal email; `/plan` picker (P1).

Requirements: STO-2, STO-4, STO-5, CAT-4, CAT-5, CFG-1..6, CFG-10, DIG-1, DIG-6..9, CHK-1, CHK-3..8,
FUL-5, FUL-6, FUL-8, ORD-5, NFR-3, NFR-4, ANA-1.

---

## 1. Time and tap budget (phone, returning card in wallet)

Happy path: home → Couples → design → keep defaults or change medium → add → checkout as guest with
Apple Pay / Google Pay.

| # | Step | Taps | Budget | Notes |
|---|---|---|---|---|
| 1 | Home → *Couples* card | 1 | 0:10 | |
| 2 | Scroll listing, tap a design | 1 | 0:45 | Filters optional (0–3 extra taps) |
| 3 | Look at preview / coloured example | 0–1 | 0:40 | Swipe gallery |
| 4 | Change medium (optional) | 0–1 | 0:20 | Defaults are a valid, sensible kit |
| 5 | *Add to cart* | 1 | 0:05 | Bottom bar |
| 6 | Added sheet → *Checkout* | 1 | 0:05 | Skips the cart page |
| 7 | Email | 1 + typing | 0:25 | Autofill |
| 8 | Address (autocomplete) | 2 | 0:40 | Skipped for download-only (DIG-6) |
| 9 | Shipping method (pre-selected cheapest) | 0 | 0:05 | |
| 10 | Wallet pay button + biometric | 2 | 0:20 | Express wallet can also fill steps 7–8 |
| | **Total** | **≤ 12** | **≈ 3:35** | Leaves ~1:25 slack for browsing |

Card typed manually adds ~45 s; still under 5:00.

### Defaults (pre-selected when the design page opens)

| Field | Default | Fallback if invalid for the design |
|---|---|---|
| Delivery (`kit`) | Full kit | Outline only if all supply sets are sold out (FUL-5) |
| Size | 8×10 (PRD §5) | Nearest supported size by area, preferring larger |
| Medium | Design's first recommended medium | Coloured pencils, then first valid medium |
| Copies | **2 on Couples designs** (incl. Couples designs reached from Groups), **1 elsewhere** (Kids, custom) | 1 |
| Supply set | 12 colours | — |

URL query params override defaults if valid; invalid params are ignored silently and defaults apply.

---

## 2. Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | Home `/` | Taps *For two* (Couples) | Navigates to `/couples`; fires `view_collection` |
| 2 | Listing `/couples` | Optionally filters (`Chip`s, filter `Sheet`), taps a `DesignTile` | Results update in place, URL updated; `filter_change`, `view_collection` re-fires with filters |
| 3 | Design page `/designs/:slug` | Views gallery: outline preview (watermarked, low-res, CAT-5) and coloured example | `view_design`; price shown for defaults |
| 4 | Design page, configurator | Changes delivery / size / medium / copies | Price updates live (CFG-3); paper line updates (CFG-1); invalid options disabled with reasons (CFG-2); `configure` per change |
| 5 | Design page | Taps *Add to cart* (bottom bar) | Item added; "Added" `Sheet` opens with *Checkout* and *Keep browsing*; `add_to_cart` |
| 6a | Added sheet | *Checkout* | If cart needs a de-dup decision (CFG-5) → go to cart with the prompt open; else → `/checkout` |
| 6b | Cart `/cart` | Reviews lines, answers de-dup prompt, applies promo | Totals recomputed on server; *Checkout* |
| 7 | Checkout `/checkout` | Contact → Shipping address → Shipping method → Payment | Each step validates and collapses to a summary; tax and shipping calculated before *Pay* (CHK-4); `begin_checkout`, `checkout_step_complete` |
| 8 | Checkout | Taps *Pay {total}* | Button locks, Stripe confirms; prices rechecked (CHK-8); redirect to confirmation; `pay` |
| 9 | Confirmation `/order/:number/confirmed` | Reads summary; downloads files if any | Polls until webhook-created order exists (CHK-7); shows downloads (DIG-4) |

---

## 3. Design page and configurator

Layout (mobile 390 px): gallery (4:5) → title, category link, rating-free meta (detail level,
orientation) → **configurator** → colour guide preview → what's in the kit → help links → similar
designs. Sticky bottom bar: `PriceTag` (live) + *Add to cart* `Button` (primary, lg).

Desktop ≥ 1024 px: gallery left (7 cols), configurator right (5 cols, sticky), bar actions inside the column.

### 3.1 Configurator order and controls

| Order | Field | Control | Notes |
|---|---|---|---|
| 1 | How you want it (`kit`) | `OptionGroup` layout `row`, 3 `OptionCard`s **side by side**, equal width, even at 390 px (DIG-1) | Outline only · Full kit · Download (this order everywhere). Each card shows its own total for the current size and copies from the quote (8×10, 2 copies, watercolour: "$36", "$50", "$6" per docs/pricing.md) |
| 2 | Size | `OptionGroup` layout `row` of 4 compact `OptionCard`s (5×7, 8×10, 11×14, 16×20) | Only sizes matching the design's aspect ratio are listed at all (PRD §5: "only offers sizes that match"); listed-but-invalid ones are disabled with reason |
| 3 | Colour with (medium) | `OptionGroup` layout `grid` (2 cols mobile) | For `outline_only` and `full_kit` it sets the paper and ink. For `download` it stays, relabelled "I'll colour with", and only changes the print-guide advice |
| 3a | Paper line | Text under the medium group with icon | "You'll get: **Cold-press watercolour paper, 140 lb (300 gsm)**. Lines printed in waterproof ink." (CFG-1) |
| 4 | Copies | `QuantityStepper` (label "Copies", 1–30, typed input + −/+), see §3.1a | Hidden for download (one file; print for personal use under the licence) |
| 5 | Supply set | `Select` or 2 `OptionCard`s: 12 colours · 24 colours (price difference from the API) | Only for Full kit |

**Download card meta:** "PDF + PNG, print at home". **Outline only:** "Printed outline + colour guide. Bring your own supplies." **Full kit:** "Outline, paper, {medium} and brushes. Everything for the night."

Paper lines per medium (CFG-1, PRD §5):

| Medium | "You'll get" line |
|---|---|
| Coloured pencils | Smooth heavyweight drawing paper. Lines printed in light grey so they vanish under colour. |
| Crayons | Heavyweight drawing paper. |
| Markers | Bleed-resistant marker paper. |
| Watercolour | Cold-press watercolour paper, 140 lb (300 gsm). Lines printed in waterproof ink. |
| Acrylic | Canvas panel. Lines printed in waterproof ink. |

### 3.1a Copies (replaces Solo/Duet/Shared formats; DECISIONS 2026-12-13)

Customers order any number of copies of the design. Prices from `docs/pricing.md` via the quote API: the first copy is
the size price, each additional copy the per-size "additional copy" price; surface surcharge per sheet.

| Element | Copy / behaviour |
|---|---|
| Label + control | **Copies** · `QuantityStepper` min 1, max 30; buttons "Fewer copies" / "More copies" |
| Price line under it (from quote) | "First copy $18 · each extra +$10" |
| Hint at 2 (Couples default) | "One each, so you can paint side by side." |
| Hint at 1 on a Couples design, size 5×7 or 8×10 | "Painting together on one sheet? 11×14 and 16×20 are big enough to share." |
| Hint on 11×14 and 16×20 (any count) | "One large sheet can be shared by two." Also as meta on those size cards: "Big enough to share". A hint, never an option |
| 6+ copies (first volume tier) | `Badge tone="success"` "Group price: 10% off prints" (tier and % from the quote: 6–11 10%, 12–19 15%, 20–30 20%) + link "Mixing designs? *Build a group pack*" → `/groups/pack?d={slug}:{copies}` |
| Supplies with copies (Full kit) | "Includes {n} {medium} set(s)" from the quote (group rule: one set per 2 people); the UI never computes supply counts |
| Typing 31+ or + at 30 | + disables at 30; note "More than 30 copies? We'll put together an events order." *Tell us about your event* → `/groups/events?people={n}` (EC-CART-06, G-22) |

The copies count is in the URL (`copies=2`). `configure` fires with `field: copies` after 500 ms of no change.

For `kit = download`, the paper line becomes: "Print on: {recommended paper for the chosen medium} — see the print guide." with medium still selectable as "I'll colour with" (affects the print guide only).

### 3.2 Disabled-with-reason (CFG-2)

Invalid options stay visible, `disabled`, with the reason as visible small text inside the card and
linked via `aria-describedby`. Reasons come from `CompatibilityRule.reason` (API) — the client never
invents them. Copy standard: say why, plainly, ≤ 60 characters.

| Combination | Disabled option | Reason copy |
|---|---|---|
| Acrylic + 5×7 | 5×7 (when acrylic chosen) / Acrylic (when 5×7 chosen) | "Canvas starts at 8×10" |
| 16×20 + pencils/crayons/markers | 16×20 | "16×20 comes on canvas or heavy paper only" |
| Intricate design + 5×7 | 5×7 | "Too detailed to colour at this size" |
| Portrait design at a cropping size | that size | "This size would crop the design" |
| Kids design + acrylic | Acrylic | "Not offered for kids — we use washable supplies" (CFG-6) |
| Kids design + non-washable set | non-washable set | (never listed; kids get washable sets only) |
| Supply set sold out | Full kit (if every set out) / that set size | "Sold out right now — try Outline only" (FUL-5) |
| PO box / military address + 16×20 canvas | (checkout, not configurator — see §5) | |

**Tapping a disabled option:** native disabled inputs don't receive clicks, so each disabled card has
a transparent overlay button (`aria-hidden`, not focusable — screen readers already read the reason) that:
1. Shows the reason inline under the group for 4 s (and for mouse users, the same text is already visible in the card).
2. Fires `configure_blocked` { `design_id`, `field`, `value`, `reason_code` }.
No toast for this (toasts are for results of actions, not explanations). *(OptionCard API exposes `onDisabledClick`.)*

### 3.3 Auto-adjust when a choice invalidates another

Rule: **the field the user just touched wins**. Any other field that becomes invalid moves to the
nearest valid value; nothing is ever left in an invalid state, and *Add to cart* is never disabled
because of a combination.

- Nearest valid size: next larger supported size; if none, next smaller.
- Nearest valid medium: design's recommended mediums in order, then pencils.

Announce every auto-adjust once, through the page's polite live region and as an inline note under
the adjusted field (visible 6 s, also with a small `Badge` "Changed" on the field label):

| Trigger | Announcement |
|---|---|
| Acrylic chosen while 5×7 | "Size changed to 8×10 — acrylic needs at least 8×10." |
| 5×7 chosen while acrylic | "Medium changed to coloured pencils — acrylic needs at least 8×10." |
| 16×20 chosen while pencils | "Medium changed to watercolour — 16×20 comes on canvas or heavy paper only." |
| Full kit chosen while all sets sold out | (not possible: Full kit is disabled) |

Fires `configure` for the user's field and `configure` with `auto: true` for each adjusted field.

### 3.4 Live price (CFG-3)

- Price is computed by the server (pricing endpoint) from `{design, size, medium, kit, copies, supply_set}`. The client may show an optimistic price from the cached price table, then reconcile.
- `PriceTag` in the bottom bar with `live` (polite `aria-live`, announces "Price {amount}" only after 500 ms of no change).
- Each `kit` OptionCard shows its own total for the current size and copies: lets the couple compare side by side (DIG-1). Download shows its single-file price.
- The bottom-bar caption reads "8×10 · Watercolour · 2 copies".

### 3.5 Design page states

| State | Treatment / copy |
|---|---|
| `loading` | Skeleton: gallery block, 2 text lines, 3 card blocks, bar with price skeleton. Bar's *Add to cart* disabled until price arrives. |
| `refreshing` (price) | Old price stays, dimmed 50%; *Add to cart* stays enabled and adds with the server-confirmed price. |
| `error` (page) | `EmptyState`: **"That didn't load."** "It's us, not you." *Try again* |
| `error` (price) | Under bar: "Couldn't update the price." *Retry*. *Add to cart* disabled until a price is known. |
| `edge:not-found` | 404 page: **"We can't find that design."** "It may have been retired. Here are some like it." + similar `DesignTile`s from the same category |
| `edge:all-sets-sold-out` | Full kit disabled "Sold out right now — try Outline only"; default becomes Outline only |
| Gallery image fails | Card shows line-art placeholder icon, "Preview unavailable"; page still works |

### 3.6 Added sheet

`Sheet side="bottom"` title **"Added to your cart"**. Shows `DesignTile` (small), chosen options in one
line ("8×10 · Watercolour · Full kit · 2 copies"), `PriceTag`. Buttons: *Checkout* (primary, full width) and
*Keep browsing* (secondary). Also, if `kit = full_kit`: one add-on row "Add a frame? +$18" *(draft, P1 hook)*.

---

## 4. Cart `/cart`

Line: `DesignTile` (thumb, 72 px) · title · options line ("Full kit · 8×10 · Watercolour") · copies `QuantityStepper` ("2 copies", same 1–30 rules as §3.1a; − at 1 becomes a remove confirm) · `PriceTag` · *Remove* `IconButton` (label "Remove {title}").
Summary card: Subtotal, "Shipping: calculated at checkout", promo field, *Checkout* (bottom bar on mobile).
Download lines carry `Badge` "Download"; shipped lines carry nothing.

### 4.1 Supply de-dup prompt (CFG-5)

Triggered when ≥ 2 Full-kit lines share a medium (e.g. two watercolour designs). An inline `Card`
above the lines (not a modal, and it never blocks checkout: if left unanswered the cart keeps one set per kit, exactly what was added. The first time *Checkout* is tapped with it unanswered, the page scrolls to it once and focuses its first option; a second tap proceeds):

> **One paint set or two?**
> Both kits use watercolours. Share one set and save {saving}, or get one each.
> ( ) One set to share — save $12
> ( ) One each
> *Save choice*

`OptionGroup` of 2 `OptionCard`s. Default: none selected (the couple decides; we never silently remove a set they paid for). Answer stored per
cart + medium; adding a third same-medium kit re-asks. Changing it later: the line shows
"Sharing one watercolour set · Change". Events: `cart_dedup_prompt` { `medium`, `line_count` }, `cart_dedup_choice` { `medium`, `choice`: `share`|`each` }.

### 4.2 Cart states

| State | Treatment / copy |
|---|---|
| `loading` | 2 line skeletons + summary skeleton |
| `empty` | `EmptyState` icon brush: **"Nothing here yet."** "Start with a scene you'd both hang on the fridge." *Browse couples* |
| `error` | **"Your cart didn't load."** "Your items are safe. Try again in a moment." *Try again* |
| `edge:supply-sold-out` | Line `Badge` warning "Supply set sold out". Text: "The 24-colour set sold out. Switch to 12 colours or Outline only." Buttons: *Use 12 colours*, *Outline only*. Checkout blocked until resolved. |
| `edge:design-retired` | Line dimmed, `Badge` "Unavailable". "This design is no longer available." *Remove* + "Similar designs" row. Checkout blocked until removed. |
| `edge:price-changed` | Line: old price struck, new price, "Price updated since you added it." Summary note; accepting is implicit by proceeding but the change is re-confirmed at pay (CHK-8, §5.4). |
| `edge:promo-partial` | Under promo: "{CODE} applied to 2 of 3 items. It doesn't cover Kids designs." Excluded lines show "Not eligible for {CODE}". (CHK-5) |
| `edge:promo-invalid` | Field error: "That code has expired." / "That code's minimum is $50." / "That code has already been used." / "We don't recognise that code." |
| `edge:promo-rate-limited` | "Too many tries. Wait a minute and try again." (NFR-6) |
| `edge:qty-over-limit` | Copies > 30 per line, or > 60 sheets in the cart (settings, G-22): stepper stops; note "More than 30 copies? *Tell us about your event*" → `/groups/events` |
| `edge:two-devices` | Server last-write-wins per line; on focus the cart refetches; if changed: `Toast` "Your cart was updated on another device." |
| `edge:guest-expiry` | Guest cart cookie lasts 30 days (CHK-1). Signed-in cart persists; on sign-in, guest cart merges in (same line config → copies added). `Toast` "We added your earlier items." |
| `edge:mixed` | Downloads and shipped kits mix freely (DIG-7). Summary splits: "Shipped items" / "Downloads". |

---

## 5. Checkout `/checkout`

Single page, stacked steps, one open at a time; completed steps collapse to a one-line summary with
*Edit*. Order summary is a collapsible `Card` at the top on mobile ("Show order · $76"), right column
on desktop. *Pay* button lives in the bottom bar on mobile once the payment step is open.

Wave 2: the Delivery step also carries the gift option and the second address
(collapsed by default, zero extra taps when unused): see [gifting-and-two-addresses.md](gifting-and-two-addresses.md).
Group packs appear in the cart as one parent line: see [group-pack.md](group-pack.md) §3.

Guest checkout allowed on main store. A *Sign in* link at the contact step opens the sign-in `Sheet`
(see [account-sign-in.md](account-sign-in.md)); express wallet buttons (Apple Pay / Google Pay via
Stripe Express Checkout Element) sit at the very top: "Express checkout".

| Step | Fields | Validation / behaviour |
|---|---|---|
| 1 Contact | Email; checkbox "Email me date-night ideas" (unchecked) | Email format on blur |
| 2 Shipping address | Full name, address autocomplete, apt, city, state, ZIP, phone (optional, "for delivery issues only") | Skipped entirely if cart is download-only (DIG-6): step shows "Nothing to ship — your files are ready after payment." US only (Phase 1). |
| 3 Shipping method | `OptionGroup` of methods with price and **arrival date including production** ("Arrives Thu, Feb 12") (FUL-6) | Cheapest pre-selected |
| 4 Payment | Stripe Payment Element (card fields hosted by Stripe, NFR-4); billing same as shipping (checkbox) | Licence and refund terms shown above *Pay* |

Above *Pay*, always (DIG-8, DIG-9, ORD-5), small text with links:
"Made-to-order kits can't be returned unless something's wrong with them. Downloads can't be
refunded once opened, unless the file is faulty. Files are for personal use — [licence]."

*Pay* label: **"Pay $76.40"** (exact total incl. tax and shipping). Disabled until tax + shipping are calculated (CHK-4).

### 5.1 Address validation

| Case | Behaviour / copy |
|---|---|
| Unknown address | Inline `Card`: "We couldn't confirm this address." Suggested: "{suggestion}" *Use suggested* / *Keep what I entered* (one override allowed, PRD §13) |
| Not in the US | "We ship within the US for now." |
| PO box / military + canvas or 16×20 | Methods that can't deliver are hidden; note: "Canvas can't ship to PO boxes. Use a street address or change the size." |

### 5.2 Shipping methods

- Carts with paints (watercolour, acrylic) hide air services (FUL-8) and show: "Paints ship by ground only, so faster options aren't available for this order."
- Seasonal cutoff passed: methods show real dates; banner "Valentine's delivery has passed for standard shipping. Express still arrives Feb 13." or, if none: "It won't arrive by Feb 14 — we'll include a printable gift note." *(draft)*
- Rates loading: method skeletons; error: "Couldn't load delivery options." *Try again*.

### 5.3 Payment states

| State | Treatment / copy |
|---|---|
| `submitting` | *Pay* shows spinner, label "Paying…", `aria-busy`, disabled. Double-tap ignored client-side; server uses an idempotency key per checkout session, so one charge and one order (PRD §13). |
| `declined` | Inline error above Payment Element: "Your card was declined. Try another card or payment method." Cart and form kept. Fires `payment_failed` { `reason`: `card_declined` }. |
| `auth_required` | Stripe 3-D Secure modal opens; cancel returns: "Payment wasn't completed. You haven't been charged." |
| `network_error` | "We couldn't reach the payment service. You haven't been charged. Try again." |
| `edge:price-changed` (CHK-8) | Server rejects before charge; `Sheet` **"Something changed"**: lists each change ("Sunset pier walk: $48 → $50", "Sold out: 24-colour set") and new total. *Pay $78.40* / *Back to cart*. No charge until accepted. |
| `edge:payments-paused` | Feature switch off: *Pay* replaced by "Checkout is paused for a few minutes. Your cart is saved." |
| `edge:queue` | Traffic spike: queue page "You're in line. Hang tight — we'll move you to checkout in about {n} min." *(draft)* |

### 5.4 Checkout loading/error

| State | Treatment |
|---|---|
| `loading` | Summary skeleton + first step skeleton |
| `error` | "Checkout didn't load. Your cart is saved." *Try again* · *Back to cart* |
| `empty` (cart emptied elsewhere) | Redirect to `/cart` (empty state) |
| `edge:item-became-unavailable` | Redirect to cart with the line flagged (§4.2) |

---

## 6. Confirmation `/order/:number/confirmed`

The browser lands here from Stripe's return URL with the payment intent id. The order is created **only
by the webhook** (CHK-7), so the page polls `GET /orders/by-payment/:pi` every 2 s up to 30 s.

| State | Treatment / copy |
|---|---|
| `confirming` | Skeleton of the summary + line: **"Confirming your payment…"** "This takes a few seconds." (`aria-live` polite) |
| `default` | Heading **"It's a date."** "We're printing your kit now. You'll get a tracking link when it ships." Order number, email ("Sent to {email}"), arrival estimate, items, totals. Downloads block if any (see [digital-download.md](digital-download.md)). Guest: `Card` "Save your order and track it later — *Create an account*" (ACC-3, prefilled email, password or magic link). |
| `default` (download-only) | **"Your files are ready."** "We've emailed you the links too." |
| `edge:slow-webhook` (> 30 s) | "Your payment went through and your order is on its way to us. We'll email {email} as soon as it's confirmed — usually within a few minutes." No retry button (prevents double orders). |
| `edge:closed-browser` | Nothing to show; webhook still creates the order and sends the confirmation email (PRD §13). |
| `error` (payment failed late) | "Your payment didn't go through. You haven't been charged." *Back to checkout* |

The `pay` event fires once on the first `default` render (guarded by order number in sessionStorage).

---

## 7. Analytics

| Event | When | Properties |
|---|---|---|
| `view_collection` | Listing renders / filters change | `collection`, `category`, `filters`, `sort`, `result_count` |
| `filter_change` | Filter chip toggled | `filter`, `value`, `on` |
| `view_design` | Design page renders | `design_id`, `collection`, `category` |
| `configure` | Any field change | `design_id`, `field`, `value`, `price_cents`, `auto` (bool) |
| `configure_blocked` | Disabled option tapped | `design_id`, `field`, `value`, `reason_code` |
| `add_to_cart` | Added | `design_id`, `size`, `medium`, `kit`, `copies`, `price_cents` |
| `cart_dedup_prompt` / `cart_dedup_choice` | §4.1 | `medium`, `line_count` / `choice` |
| `promo_apply` | Code submitted | `result` (`ok`\|`partial`\|`invalid`\|`expired`\|`min_spend`\|`used`) |
| `begin_checkout` | Checkout opens | `cart_value_cents`, `item_count`, `has_download`, `has_shipped` |
| `checkout_step_complete` | Step collapses | `step` (`contact`\|`address`\|`shipping`\|`payment`) |
| `price_change_shown` | §5.3 sheet | `delta_cents` |
| `payment_failed` | Any payment failure | `reason` |
| `pay` | Confirmation default | `order_number`, `value_cents`, `payment_method_type` |

---

---

## Open questions

1. ~~Duet vs Shared default~~ Resolved 2026-12-13: formats replaced by copies (default 2 on Couples).
2. ~~Group-pack line limit~~ Resolved: 30 copies per line, then the events form.
3. Prices: provisional list in `docs/pricing.md` (2026-12-13); the UI renders quote results only.
4. Is an express wallet allowed to skip the explicit licence/refund text? Spec keeps the text visible above the express buttons too.
