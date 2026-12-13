# UI review: Wave 2 screens built so far

Reviewer: ux-designer · 2026-12-13 · Against: `docs/design/` (ia.md, brand.md, flows/*, wireframes/*) as updated today,
including three owner decisions made today: name **Brush and Blush**, brand **Direction A** (+ `kids` theme), and
**copies replace Solo/Duet/Shared**.

Scope: what exists under `apps/web/src` and `apps/admin/src` at the time of review. No code was edited.

| Area | Status |
|---|---|
| Home, listings, search, design page (catalog-gate) | Built, reviewed below |
| Reviews section, wishlist button, wishlist + shared wishlist pages (catalog-gate) | Built, reviewed below |
| Layout / nav / footer, configurator, cart, checkout, confirmation (commerce) | **Not built yet**: design page uses a read-only configurator fallback |
| Custom photo-to-outline (custom-outline) | **Not built yet** |
| Group pack, gifting, two addresses (commerce) | **Not built yet** |
| Admin console (admin-pipeline) | **Skeleton only** (M1 health page) |

Owner rules applied: G-36 (custom photos: uploader + trained moderators only), G-39 (kids reviews text only),
M34-F01 (group packs may mix kids and couples designs).

Severity: **P0** blocks the milestone (accessibility failure, broken flow, spec contradiction that misleads
customers); **P1** must fix before launch; **P2** polish.

---

## 1. Shell and cross-cutting (owners: commerce for layout; platform/catalog-gate as noted)

| # | Sev | File | What's wrong | What it should be |
|---|---|---|---|---|
| 1.1 | P0 | `apps/web/index.html` | No font stylesheet, so Fraunces / DM Sans never load and every heading falls back to Georgia/system. `<title>Brush &amp; Blush</title>`. No `data-theme`. | Add `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>` + `<link rel="stylesheet" href="{themes.main.fontHref}">` (components.md "Setup"); `<html lang="en" data-theme="main">`; `<title>Brush and Blush</title>` |
| 1.2 | P0 | `apps/web/src/App.tsx` | No layout route: pages render with no top bar, menu sheet, cart icon, footer or `ToastProvider`. Nobody can reach the cart or menu on a phone (STO-2). | Commerce layout per ia.md §3 (56 px sticky top bar: menu, wordmark "Brush and Blush", search, cart with count; menu order Couples, Groups, Kids, Custom, then Wishlist, My designs, Help, Account), footer, and `<ToastProvider>` wrapping the routes |
| 1.3 | P1 | `apps/web/src/pages/catalog/components.tsx:132` (`useTitle`) | Page titles end in `· Brush & Blush` | `· Brush and Blush` (brand.md "Writing the name") |
| 1.4 | P1 | `apps/api/src/catalog/seo.service.ts:204` (catalog-gate) | Fallback HTML title `Brush &amp; Blush` | `Brush and Blush`; also check OG `site_name` |
| 1.5 | P2 | `apps/web/src/App.tsx` `HealthCheck`, `apps/admin/src/App.tsx` | "Brush &amp; Blush", raw Tailwind rose/stone/slate colours instead of tokens | "Brush and Blush"; use `bg-bg text-ink` tokens (admin.md §1: admin uses `@bb/ui` main theme, not a dark slate palette) |
| 1.6 | P1 | `pages/catalog/components.tsx` `PageShell`; `ListingPage`, `DesignPage` | Kids pages render in the main theme | Wrap kids routes (`/kids/*`, design pages where `audience === 'kids'`, kids sections) in `data-theme="kids"` (new `kids` theme in `@bb/ui`, brand.md "Kids pages"). Suggest `PageShell audience="kids"` sets the attribute |
| 1.7 | P1 | `pages/catalog/routes.tsx` | `groups/:view` will also catch `/groups/pack` and `/groups/events` (group-pack.md) if those routes are added later without explicit entries | Commerce adds explicit `groups/pack` and `groups/events` routes (static segments outrank `:view`); catalog reserves `pack` and `events` as view slugs |

## 2. Home `pages/catalog/HomePage.tsx`

| # | Sev | Line | What's wrong | What it should be |
|---|---|---|---|---|
| 2.1 | P0 | 18 | `FALLBACK_TILES` marks Custom `available: false`, so "Coming soon" shows whenever the home API is slow or fails, contradicting the live Custom entry | Fallback `available: true` (no badge); show the badge only when the API says the switch is off (custom.md §0). `/custom` itself handles the switch-off waitlist |
| 2.2 | P2 | 41 | Hero illustration hidden below `lg`; collection cards have no imagery | Mobile shows the line-art hero (home wireframe ①); cards get a 96 px line-art tile left of the text on mobile |
| 2.3 | P2 | 93–95 | Step copy fine. "How it works" step 3 drops the timer/playlist detail on desktop only | OK as is; keep alcohol-free |

## 3. Listing / search `pages/catalog/ListingPage.tsx`

| # | Sev | Line | What's wrong | What it should be |
|---|---|---|---|---|
| 3.1 | P1 | 14 | Orientation filter offers **Square**, but no square designs exist (DECISIONS: none of the four sizes is square), so it always returns zero | Drop `square` from the options (or build options from `FilterOptions` with counts) |
| 3.2 | P1 | `components.tsx` `DesignGrid` | No wishlist heart on tiles (reviews-and-wishlists.md B1: heart on every `DesignTile`) | Use the new `DesignTile action` slot (added today in `@bb/ui`) with `IconButton label="Save {title} to wishlist" pressed` |
| 3.3 | P2 | 186 | Count + sort sit in a row that wraps awkwardly at 390 px | Mobile: sort as a full-width `Select` under the filter button row, count in the heading line (listing wireframe) |

Everything else matches: URL state, 24 per page with Show more, removable chips with "Remove filter X", kids
listings swap pairing for age and hide non-washable mediums, designed empty/loading/error states. Good work.

## 4. Design page `pages/design/DesignPage.tsx`

| # | Sev | Line | What's wrong | What it should be |
|---|---|---|---|---|
| 4.1 | P1 | 108–113 | No review summary under the title | When `summary.count > 0`: `StarRating value={avg}` + "4.6 · 38 reviews" link that scrolls to Reviews (A1). Nothing when zero |
| 4.2 | P1 | `wishlist/WishlistButton.tsx:33,46` | Guest heart tap navigates away to `/sign-in`, losing the page | Open the sign-in `Sheet` ("Sign in to save designs") and save the design after sign-in (B1). Interim acceptable only until commerce ships the sheet |
| 4.3 | P2 | `WishlistButton.tsx:64` | Status text appears beside the heart and shifts the title layout | Once `ToastProvider` exists: toast "Saved to your wishlist." with *View*; remove shows *Undo* (B1). Keep the live region hidden (`sr-only`) meanwhile |
| 4.4 | — | 16–29 | Configurator fallback is fine as a placeholder. Note for commerce: the slot must implement the **copies** control (`QuantityStepper`, default 2 on Couples, 1 elsewhere, 1–30, events form above 30), not formats (purchase.md §3.1a) | — |

## 5. Reviews `pages/design/ReviewsSection.tsx` (CAT-10)

| # | Sev | Line | What's wrong | What it should be |
|---|---|---|---|---|
| 5.1 | P0 | 13, 134 | Stars filled with `text-accent` (marigold `#E8A33D`): about 2.1:1 on white, fails WCAG 1.4.11 (3:1 for graphics) | Use `@bb/ui` `StarRating` (ochre `warning`, tested ≥ 3:1) for display and input |
| 5.2 | P0 | 56–74, 157 | Guests can write a whole review, then get a 401 and a link that navigates away and loses the text | Check sign-in when *Write a review* is tapped; guests get the sign-in sheet first (A2). Never discard typed text |
| 5.3 | P1 | 85 | Average printed raw (`4.583333…` possible) and stars rounded (`Math.round`), so 4.6 shows five full stars | `average.toFixed(1)`, partial fill via `StarRating` |
| 5.4 | P1 | 107–110 | "Older reviews" replaces the list with page 2 (new `useAsync` key) instead of appending; no way back | Show first 3 on the page + *See all {n} reviews* → `/designs/:slug/reviews` with sort and paging (A1), or append pages in place |
| 5.5 | P1 | 131–137 | Radio names are "1 stars"…"5 stars"; no visible meaning; error not linked to the group, focus not moved | `StarRating onChange` gives "4 stars: Really liked it" + visible label, and `error` wiring. Error copy "Choose a star rating." |
| 5.6 | P0 | 148–152 | The photo field shows on **kids** designs, but the owner ruled kids reviews text only (G-39, DECISIONS 2026-12-13). Also a raw `<input type="file">`: no thumbnails, no remove, no client type check | Pass the design's audience: kids designs render no Photos field and show "Reviews of kids designs are text only, to keep children's photos off the site." Elsewhere render photos only when the API enables review photos (off in production until vendors are live), using `FileDrop multiple maxFiles={4} maxBytes={REVIEW_LIMITS.maxPhotoBytes} accept={REVIEW_PHOTO_TYPES}` with thumbnails + Remove (A2, A3). The API must also refuse photos on kids reviews |
| 5.7 | P1 | 98 | Empty-state copy "Tell other couples how it went" also appears on kids designs | "No reviews yet. Made this one?" + *Be the first to review it* (A1) |
| 5.8 | P2 | 25, 38 | "Verified purchase"; date via `toLocaleDateString()` (locale-dependent, "12/13/2026") | **Bought this kit**; "November 2026" (`en-US`, month + year) |
| 5.9 | P2 | 114–117 | After sending, no "Being checked" card and no *Edit your review* for someone who already reviewed (one per person per design; a second submit will fail) | Show the author's pending card (A3) and switch the button to *Edit your review*; handle the duplicate error with that copy |
| 5.10 | P2 | — | No distribution bars, no photo strip / gallery | A1 summary + photo strip (P1 for launch, fine to follow) |

## 6. Wishlist `pages/wishlist/WishlistPage.tsx` (CAT-9)

Routes as built (`/wishlist`, `/wishlist/shared/:token`) are accepted; ia.md and the flow were updated to match.

| # | Sev | Line | What's wrong | What it should be |
|---|---|---|---|---|
| 6.1 | P0 | 19, 29 | Saved designs can't be removed from the wishlist page (tiles have no heart) | Pressed heart in each tile via `DesignTile action`; remove shows *Undo* (B2) |
| 6.2 | P1 | 100 | *Stop sharing* acts immediately; the partner's link dies without warning | Confirm sheet: "Turn off this link? Anyone who has it won't be able to open it. You can make a new one later." (B2) |
| 6.3 | P2 | 16, 26 | Group headings "Couples and groups" / "Kids" | "For two and groups" / "For little artists" (brand voice; still two separate lists, CAT-7 ✓) |
| 6.4 | P2 | 64 | Signed-out empty state has no description | Add "Save designs with the heart and share the list with your partner." |
| 6.5 | P2 | 94 | Copy only; no native share on phones | Add *Share…* via `navigator.share` when available, falling back to copy (B2) |
| 6.6 | P2 | 154 | Shared page lacks "Saved on Brush and Blush." under the heading | Add the line (B3); signed-in viewers' *Save to my wishlist* can follow later |

## 7. Not yet built: what to build against

- **Configurator / cart / checkout (commerce):** copies instead of formats (purchase.md §3.1a, cart §4: "2 copies"
  stepper), prices only from the quote API (`docs/pricing.md` values), gift + second address in the Delivery step
  (gifting-and-two-addresses.md, checkout wireframe "Wave 2"), group pack parent line (group-pack.md §3).
- **Custom (custom-outline):** flows/custom.md + wireframes/custom.html. Highest-risk details: never show an
  unscanned upload or any refusal thumbnail; `generic` refusal copy is the only thing a hash match ever shows;
  consent unticked by default and stored with the upload; regenerate cap from settings.
- **Admin (admin-pipeline):** admin.md + wireframes/admin-review-queue.html. Use `@bb/ui` `ImageCompare` for side by
  side, keyboard map §2.2, bulk only after a sample with the kids first-approval-only rule, upload photos hidden
  behind a logged reveal.

New `@bb/ui` components available today: `QuantityStepper`, `Stepper`, `ProgressBar`, `FileDrop`, `AddressCard`,
`StarRating`, `ImageCompare`, plus `DesignTile action` and the `kids` theme (components.md).

I'll re-review each lane's screens as they land.
