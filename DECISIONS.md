# Decisions

## 2026-12-13 — Intimate collection runs as a sister site from one codebase
Every storefront-scoped row (designs, collections, carts, orders, promo codes, settings) carries
`storefront` (`main` | `intimate`). The intimate storefront gets its own domain, cookies, merchant
account and Azure storage account. Why: Stripe reviews what a site shows, not only what it charges;
age-verification laws key on a site's share of explicit content; it protects the kids and general brand.
The main storefront never serves adult-rated designs at any gate level.

## 2026-12-13 — Storefront is a Vite + React SPA with server-side head injection
Same stack as DocuIntelli. The NestJS server injects title, meta, OG and JSON-LD per route and
prerenders collection/category pages on publish. Adult routes get noindex and a generic OG card.
Keep the storefront behind a clean API boundary so it can move to Next.js later if organic search
becomes the main acquisition channel.

## 2026-12-13 — Intimate collection removed from the MVP
The owner removed the Intimate collection from the MVP. This supersedes the sister-site and
mixed-cart discussion for now. The MVP is the main store only: Couples, Groups, Kids, digital
downloads, admin and seeding. Out of scope for the MVP: age gate (levels, region rules,
age verification), adult payment provider, sister site, discreet-delivery flows, adult seeding
(the 600 Intimate designs), and adult-specific edge cases.
Kept as cheap hooks so Intimate can return without a painful migration: the `rating` enum keeps
its adult values (unused, rejected on write by a guard), and storefront-scoped tables keep a
`storefront` column that only takes `main` for now. No adult code paths are built.
Launch catalog target becomes 2,400 designs (Couples 1,500, Kids 900).

## 2026-12-13 — UX: design-system and configurator choices (ux-designer)
- Brand: two directions in `docs/design/brand.md`; UX recommends A "Sunday Studio" (rose/cream, Fraunces + DM Sans).
  Owner still picks. Both ship as themes in `@bb/ui` (`data-theme="main" | "bright"`), so the choice is a token swap.
- Delivery choice order is Outline only · Full kit · Download everywhere (DIG-1 wording), each card with its own price.
- Disabled options stay visible with an API-supplied reason (CFG-2), including acrylic on kids designs (CFG-6),
  rather than being hidden. Tapping one explains inline, not in a toast. When a choice invalidates another field,
  the other field moves to the nearest valid value and the change is announced.
- Cart supply de-dup (CFG-5) never pre-selects and never blocks checkout; unanswered keeps what was added.
- `@bb/ui` is consumed as TS source; `src/theme.css` and `tailwind-preset.cjs` are generated from `tokens.ts`
  and tests fail on drift or on any AA contrast regression.

## 2026-12-13 — PRD Phase 2 is part of the MVP
The owner moved PRD Phase 2 into the MVP: custom photo-to-outline (CUS-*, MOD-8..17), the group
pack builder (CFG-7), ship-to-two-addresses (CFG-8, FUL-11), gifting with a message (CHK-10),
reviews (CAT-10) and wishlists (CAT-9). Intimate stays out.
Consequences:
- Custom uploads need nudity/sexual-content scanning and known-CSAM hash matching before any
  conversion (MOD-8, MOD-9), plus a written reporting procedure with legal counsel (MOD-10).
  Hash-matching vendors approve customers before granting access, so the owner should apply early.
  Custom stays behind a feature switch, off in production until that pipeline and procedure are live.
- A dedicated custom-outline-engineer agent owns the upload, safety and conversion lane.
- Custom accepts photos with children in ordinary family settings, general rating only (PRD §6).

## 2026-12-13 — Platform (M1) choices (platform-engineer)
- **Adult ratings are blocked in three places, not one.** `isRatingWritable` (contracts) in
  `DesignIntegrityService`, plus CHECK `designs_no_adult_rating_mvp` and `order_items_no_adult_rating_mvp`.
  The mock payment provider also refuses any adult-rated line (PAY-3 per item). If Intimate returns,
  dropping those two CHECKs and adding `intimate` to the `Storefront` enum are the first migrations.
- **Kids separation is enforced by the database.** `designs.audience` is copied from the collection and pinned by
  a composite FK `(collection_id, audience) -> collections(id, audience)`; CHECK ties `rating = kids` to
  `audience = kids` and requires an age band. Category must belong to the collection (composite FK
  `(category_id, collection_id)`). The Groups view is a `MerchView` limited to one audience (couples).
- **Custom designs have no collection or category** (CHECK `designs_catalog_has_collection`), are general rating
  only, and need an owner. The owner-only read rule is `canReadDesign` in contracts; catalog queries must also filter
  `is_custom = false`.
- **Sessions:** access JWT (15 min, `bb_at`, path `/`) + opaque refresh token (`bb_rt`, path `/api/auth`, DB-stored
  as sha256, rotated, family revoked on reuse). SameSite=Lax rather than Strict so magic-link and OAuth landings
  keep the session. Staff refresh tokens last 12 h, customers 30 days. Gate level is never in the token.
- **Staff never get cookies from the first factor.** Every sign-in method (password, magic link, Google, Apple)
  goes through one `completeFirstFactor`: staff get a 5-minute `mfaToken` and must pass TOTP (or enrol). `@Roles()`
  routes require `mfa=true` in the access token. TOTP codes are single-use (Redis replay key); secrets sealed with
  AES-256-GCM (DocuIntelli secret-box format).
- **Users are storefront-agnostic** and carry no age-gate fields in the MVP. Account linking / couple profiles
  (RET-3) will be a join table; nothing assumes one account per household.
- **Sign-up signs the customer in immediately** and emails a magic link that doubles as email verification
  (`emailVerified` stays false until used). Auth emails send inline; order emails go through the `email` queue.
- **Migrations are reversible by convention**: every `prisma/migrations/*/down.sql` exists (test-enforced) and
  `npm run db:down-migration` runs the latest one. Verified 2026-12-13 by rolling all four migrations back to
  an empty schema on a scratch DB and re-applying. The Phase 2 down refuses while any upload is `frozen` (legal hold).
- **Tests never reset a database.** Prisma blocks `migrate reset` when an AI agent runs it, and a suite that drops
  data is a liability anyway. `npm test` runs `prisma migrate deploy` against `brushblush_test` and the suites are
  written to pass on a reused DB (unique emails/IPs, idempotent seed, tests delete only rows they created).
- **Workspace packages:** `@bb/config` and `@bb/contracts` compile to CJS `dist` for Node (built on postinstall);
  Vite apps and vitest alias them to TS source. `@bb/ui` is consumed as source through its own `exports`.
- **CLI tools run through `scripts/bin.cjs`** because npm's `.cmd` shims broke on the `&` in the original folder
  name. Kept after the rename to "Brush and Blush": it works on any path and in Docker.
- **Pinned majors match the stack, not "latest":** NestJS 11, Prisma 6, TypeScript 5.9, vitest 3, Vite 6, zod 3,
  otplib 12, BullMQ 5. Known debt: zod 3 has advisory GHSA-mrhx-c7xc-m3w5 (fixed only in zod 4); contract arrays are
  bounded meanwhile. Prisma 6's transitive `effect`/`deepmerge-ts` advisories go away with Prisma 7.
- **ESLint `consistent-type-imports` is off**: its autofix would turn Nest constructor-injected classes into
  `import type` and silently break DI metadata.
- **Custom outlines switch** (`CUSTOM_OUTLINES_ENABLED`) defaults off, and the API refuses to turn it on in production
  while `CONTENT_CLASSIFIER_DRIVER` or `HASH_MATCHER_DRIVER` is `mock`.
- **Shipping rates** come from a placeholder table in the mock `FulfilmentProvider` (US only, per-item + oversize).
  All prices in the seed are placeholders pending the owner's pricing decision.
- **Square designs**: none of the four PRD sizes is square, so the seed has no square designs. Owner to decide on a
  square size or letterboxing before the pipeline generates square art.

## 2026-12-13 — Together AI is the LLM provider, as in DocuIntelli
All text-LLM work goes through Together AI's OpenAI-compatible chat API
(`https://api.together.xyz/v1/chat/completions`), the provider DocuIntelli uses
(`DocuIntelli-azure/server/src/services/llmRouter.ts`). Port its lessons:
- One `LlmClient` interface (token `LLM_CLIENT`) with a Together implementation and a mock for tests.
- The model name is an admin setting (`LLM_MODEL`), not code, so it changes without a release.
- Send `reasoning: { enabled: false }`: Together's thinking models otherwise spend max_tokens on
  hidden reasoning and return an empty answer with HTTP 200.
- Retries with backoff, a first-byte timeout, and a per-run cost cap (SEED-4).
- `TOGETHER_API_KEY` in env; never logged.
Uses: seed brief expansion and metadata (titles, descriptions, tags, colour guides, detail level,
age band; PRD §18 steps 1 and 6), prompt building, and text checks on review text and gift
messages. Not used for image safety decisions (those stay with ContentClassifier/HashMatcher).
Image generation stays behind ImageGenerator; Together's hosted image models are one candidate (D3).

## 2026-12-13 — Product name: Brush and Blush
The owner confirmed the product name is Brush and Blush (no longer a working name). Use it in
customer-facing copy, page titles, emails and metadata. Brand direction is still open.

## 2026-12-13 — Provisional launch prices
The owner asked for prices to be set for now. `docs/pricing.md` is the price list: outline price
per size, a per-sheet surface surcharge by medium, supply sets for Full kit, downloads per size,
custom +$15, group volume tiers, and shipping at $6.95 (free from $60). Every amount is admin-editable
(ADM-6) and should be revisited once fulfilment and supply costs are known.

## 2026-12-13 — Every outline master is a vector; nothing is printed from an upscaled raster
Owner requirement: any design must resize to any canvas size without blur.
- The master for every design (catalog and custom) is an SVG. Generated or converted raster
  images are only an intermediate: they are cleaned to pure black/white and traced to vector, and
  the raster is kept for audit only.
- Trace to **centerlines**, not filled outlines: skeletonise the cleaned line art, fit the
  centerlines to Bézier paths, and store them as strokes. A filled-outline trace (plain potrace)
  makes lines grow thicker as the print gets bigger; centerline strokes let us set line weight per
  size in physical units (FUL-1, §13 "lines too thin/heavy"). Defaults: about 1.0 pt at 5×7,
  1.5 pt at 8×10, 2.0 pt at 11×14 and 2.5 pt at 16×20, admin-editable, with lighter grey strokes
  for pencil (ink profile).
- Print files and downloads are rendered from the SVG at exact size: the PDF keeps the vector
  paths; the PNG is rasterised from the vector at 300 DPI for that size. Previews and thumbnails
  are rasterised from the vector, then watermarked.
- Quality gate after tracing: render the vector back and compare it with the cleaned raster
  (overlap score), re-check closed regions on the vector render, and check that the smallest
  closed region is still colourable at the smallest size offered. A design that fails at a size
  does not offer that size.
- Coloured examples are preview images only and may stay raster.
- Generation resolution therefore doesn't limit print size: generate at about 1 MP.

## 2026-12-13 — Image generation: Higgsfield first, Together AI as fallback
The owner has a Higgsfield account. `ImageGenerator` becomes a chain: Higgsfield first, then
Together AI when Higgsfield fails (error, timeout, throttling, `nsfw`/refusal or a quality-gate
reject after the retry budget). The image used and its provider and model are stored with the design (MOD-5).
- Higgsfield API: `https://api.higgsfield.ai`, header `Authorization: Key <id>:<secret>`
  (`HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET`), async submit then poll `status_url`, statuses
  queued/in_progress/completed/failed/nsfw/canceled, `Idempotency-Key` on submit. Outputs are kept
  only about 7 days: download to our storage at once. Rate limits aren't published, so honour 429s
  and back off, then fall back. API use is billed from a separate pay-as-you-go balance, not the app
  subscription. Keys come from console.higgsfield.ai.
- Candidate models to trial: outlines on Higgsfield Recraft V4.1 / Z-Image Turbo / Ideogram 4.0 /
  Qwen Image 3; coloured examples with Qwen Image 3 edit (reference image). Together fallback:
  Qwen Image or FLUX.2 [dev] for outlines, FLUX.1 Kontext [pro] for coloured examples. Model per
  job is an admin setting.
- **Customer photos never go to Higgsfield.** Its terms (§4.4) let it train on inputs and outputs
  unless you're an Enterprise customer, which conflicts with CUS-9. Custom outlines use our own
  conversion (and any future model only after its data terms are checked).
- Higgsfield's terms allow commercial use of outputs (§4.4). Outputs still pass our likeness and
  copyright review (MOD-4).

## 2026-12-13 — Copies replace the Duet/Shared formats
The owner replaced the PRD's formats (Solo, Duet, Shared, Split) with a **copies** control:
customers order any number of copies of a design. It defaults to 2 on Couples designs and 1
elsewhere. The first copy is the size price; each additional copy is the per-size
"additional copy" price. "One big sheet to share" is a hint on 11×14 and 16×20, not an option.
Group packs use the same control with the volume tiers from `docs/pricing.md`; above 30 copies
goes to the events form. Remove `format` from the configurator, cart and pricing contracts
(keep the DB enum column nullable or drop it in a migration).

## 2026-12-13 — Brand direction A, "Sunday Studio" (the mature direction)
The owner chose the mature brand: Direction A, "Sunday Studio" (rose and cream with aubergine ink,
Fraunces + DM Sans), over B "Bright Linework", which reads as a kids' craft brand. It is the `main`
theme in `@bb/ui`. Kids pages use the same brand with brighter accents from the A palette.
("After Hours", the Intimate sister-site theme, stays deferred.)

## 2026-12-13 — QA: findings tests live outside `npm test`; privacy plan replaces the gate plan (qa-safety-reviewer)
- Tests that encode open review findings are expected to fail, so they live in `test/e2e/api/*.qa.test.ts` and run
  with `test/e2e/vitest.qa.config.ts`, not in the root `npm test` that every lane must keep green. When a finding is
  fixed, the owning lane moves its test into `apps/api/test/` and QA deletes the copy.
- Playwright lives in `test/e2e` with its own `package.json` (not a workspace), so adding it didn't touch the root
  lockfile while six agents share it. It targets the running compose stack and creates only run-tagged rows.
- With Intimate out, `docs/qa/gate-integrity-plan.md` now protects custom-design privacy, unpublished/retired designs,
  kids/couples separation and signed-URL scope; PAY-3 stays as a regression. The Intimate-era plan is kept as an
  appendix with a status per item.

## 2026-12-13 — Catalog (M2) + reviews / wishlists choices (catalog-gate-engineer)
- **One visibility rule, two forms.** `apps/api/src/catalog/visibility.ts` (`PUBLIC_DESIGN_WHERE` + `PUBLIC_DESIGN_SQL`):
  storefront `main`, status `published`, `is_custom = false`, rating general|kids, placed in a collection/category.
  Every public read (lists, search, detail, Groups, home carousel, "more like this", sitemap, SEO head, wishlists,
  reviews, public previews) uses it. Hidden, retired, custom and never-existed slugs return the identical 404.
- **Kids separation (CAT-7) = one audience per result set.** With Intimate out, the boundary is kids vs couples.
  Listings take their audience from the collection or merch view; search takes `audience` (default couples) and only
  reports the *count* for the other audience (`otherAudienceTotal`), never titles. Merch views also filter on
  `design.audience = view.audience`, so a kids design wrongly attached to Groups still never shows. Wishlists return
  `couples` and `kids` as two lists.
- **Search** is PostgreSQL full-text through an IMMUTABLE SQL function `bb_design_tsv(title, description, tags)`
  (weights A/C/B) with a GIN expression index (migration `20261213210000_catalog_search`), so `schema.prisma` is
  unchanged. `websearch_to_tsquery` handles user syntax safely. With the default `popular` sort a search orders by
  relevance first.
- **From-price** is the lowest Download price across a design's active sizes (wireframe: "from = Download").
- **Public previews are stable, cacheable URLs, not signed** (`/api/assets/previews/:assetId`, 5-minute CDN life):
  previews are public by design and signed URLs would defeat the CDN. CAT-5 is enforced at serving time: SVG is
  re-wrapped (source embedded as an inert data-URI `<image>`, metadata/scripts stripped, downsized to <= 1200 px,
  tiled watermark); raster previews must already be watermarked by the imaging worker and are refused above 1200 px.
  Private assets (masters, custom outlines, review photos, print files) only get short-lived signed URLs
  (`SIGNED_PREVIEW_TTL_SECONDS`) from `AssetService` (global module), after the caller's entitlement check.
- **Custom designs (CUS-7):** the owner may get a signed URL for the `preview` / `coloured_example` only (never the
  master before purchase); moderators and the store owner may see any non-print kind, and staff privileges count only
  in a TOTP-verified session. Everyone else gets the same 404.
- **Signed URLs in compose:** `AZURE_STORAGE_PUBLIC_ENDPOINT` (new env key, set to `http://localhost:10010/devstoreaccount1`
  for the `api` service) rewrites the origin of Azurite SAS URLs; the SAS signature covers the path, not the host.
- **Head injection:** `SeoService` builds title/meta/OG/JSON-LD (Product + BreadcrumbList, Organization + WebSite on
  home) from the same public data. `GET /api/seo/render?path=` returns the SPA shell with tags and the right status
  (production nginx target); `GET /api/seo/tags` feeds a Vite plugin (`apps/web/seo-head.ts`) for dev and the compose
  `vite preview`. Search, wishlist, account, cart and checkout routes are noindex. Sitemap / robots served by the API
  and proxied at `/sitemap.xml` / `/robots.txt`. Prerendering collection pages on publish is not built (head injection
  covers SEO for now).
- **Reviews (CAT-10):** always created `pending`; photos (max 4 x 8 MB, JPEG/PNG/WebP sniffed from bytes) go through
  `ContentClassifier` before storage (refuse => 422, review => flagged in the case signals) into the private `uploads`
  container under `reviews/`. Each submission opens / refreshes a `ModerationCase` (queue `review`); editing an approved
  review sends it back to pending. Decisions via `POST /api/reviews/:id/decision` (moderator/reviewer, TOTP) or
  `ReviewsService.decide`, audited. Public authors show as first name + initial; `verifiedPurchase` when the reviewer
  has an order item for the design. Text checks through `LlmClient` are not wired yet.
- **Wishlists (CAT-9):** one per customer, created on first use. Share token = 18 random bytes (24 url-safe chars);
  `?rotate=1` replaces it (old link dies), DELETE revokes. Shared view is public, `no-store`, `X-Robots-Tag: noindex`,
  shows the owner's first name only, and re-applies visibility (retired items are counted, never named).

## 2026-12-13 — Owner confirmed three privacy and safety rules (QA gaps G-36, G-39, M34-F01)
- **Custom designs and photos (G-36):** readable only by the customer who uploaded them and by
  trained moderators. The owner role and other staff roles cannot read them. Every staff view is
  logged (MOD-14).
- **Reviews of kids designs (G-39 / M2-F08):** text only, with no photo uploads, because photos of
  finished kids pieces may show children. Photo reviews elsewhere go through the full upload safety
  path (classifier plus hash matching) and stay off in production until the real vendors are connected.
- **Group packs (M34-F01):** a pack may mix kids and couples designs. Every kids line is forced to
  washable, kids-safe supplies (CFG-6).

## 2026-12-13 — UX: Wave 2 design choices (ux-designer)
- **Custom: sign in before choosing a photo**, not after the work is done, because uploads belong to an account and the
  photo must stay private. **No upload is echoed back until it passes the scan**: no thumbnail while checking or on any
  refusal. Refusal copy is keyed by an API `refusalCode`; a hash match only ever shows the `generic` copy, which is also
  used for unclassified refusals, so it can't single anything out (MOD-10). Consent checkbox is unticked by default.
- **Copies everywhere:** one `QuantityStepper` (1–30) is the copies control on the design page, the cart line and the
  group pack head count; 6+ copies shows the volume tier from the quote; above 30 goes to `/groups/events`. The group
  pack builder exists for *mixes* of designs (kids and couples may mix, per M34-F01, but the picker keeps two tabs and
  kids rows are forced to washable supplies) and shared supplies; a single design at 6+ copies gets the group price on
  its own page. Download is disabled (with a reason) inside group packs.
- **Reviews:** kids designs get a text-only form (G-39); photo fields elsewhere render only when the API enables
  review photos. **Upload moderation is hidden from the owner role** too (G-36).
- **Gift and second address are collapsed checkboxes in the Delivery step** (zero extra taps when unused). Tracking goes
  to the buyer only, never the recipient. A shared supply set can't cross addresses; the server re-quotes.
- **Kids theme:** `data-theme="kids"` = Sunday Studio with brighter fills/accents from the A palette (bg, surface-2,
  primary-soft, accent, line, rounder radii). Text, actions, status and focus colours are identical; AA tests run on
  both themes. Direction B tokens were removed.
- **Admin bulk approve is zero-tolerance**: any reject in the sample (default 10) turns bulk off for that batch; kids
  bulk approvals count as first approval only and the second review is always one at a time. Upload photos stay hidden
  behind a logged two-step reveal; the only moderator action on suspected CSAM is "Report", which hides it from all staff.
- Wishlist routes follow what catalog-gate built (`/wishlist`, `/wishlist/shared/:token`) rather than `/account/wishlist`.
- **QA M2 fixes (same day):** previews are now always watermarked PNG rasters (<= 1200 px) rendered with
  `@resvg/resvg-js` (new `@bb/api` dependency); no vector ever reaches a shopper. Visibility also requires
  `retired_at IS NULL` and `published_at` / `scheduled_at` null or in the past. Custom-design assets: the design's
  customer (watermarked preview kinds) and TOTP-verified **moderators** only; the store-owner role gets nothing special
  (G-36 default) and every moderator view is audited (MOD-14). Review photos: hash-matched first (MOD-9); a match
  preserves the image as a frozen `Upload` (legal hold), freezes the account, revokes its sessions and opens an
  escalated `upload`-queue case; the customer sees the generic refusal. Photo reviews are refused in production while
  either safety driver is a mock (text reviews stay on); kids-design reviews are text-only pending the owner (G-39);
  only moderators see photos in the review queue (logged); rejected reviews lose their photos; 10 submissions per
  account per hour; disabled accounts are refused by the wishlist and review services at once. Catalog CDN life is
  60 s + 30 s SWR, previews 120 s.

## 2026-12-13 — Defaults for moderation hours, touch-up and the reporting contact
- Moderation "one business day" clock (MOD-13): Monday–Friday, 9:00–17:00 US Central, US public
  holidays excluded. Admin settings, editable.
- Paid human touch-up for custom outlines (CUS-12, P1): not in the MVP.
- Reporting contact for MOD-10: a `LEGAL_REPORT_CONTACT` setting, empty for now. The code path
  (freeze, preserve, escalate) is built regardless. Before custom outlines or review photos go live in
  production, the owner fills it in and the reporting procedure is written. This sits alongside
  connecting the real safety vendors, which the production guard already requires.

## 2026-12-13 — Platform: QA review M1 fixes (platform-engineer)
- **Production refuses mocks and dev endpoints (M1-F01).** `@bb/config` refuses, with `NODE_ENV=production`:
  `PAYMENT_DRIVER=mock`, `EMAIL_DRIVER=mock`, `STORAGE_DRIVER=local`, `IMAGE_GENERATOR_DRIVER=mock`, `LLM_DRIVER=mock`,
  `FULFILMENT_DRIVER=mock` (unless `ALLOW_MOCK_FULFILMENT=true`), the default `SEED_OWNER_PASSWORD`, http or local
  (`localhost`, `*.local`, `azurite`...) `PUBLIC_URL` / `ADMIN_URL` / `API_PUBLIC_URL` / CORS origins / public blob
  endpoint, Azure connection strings over http or on the Azurite account, Stripe without a webhook secret, SMTP
  without a host, and `TRUST_PROXY` values that trust everyone. **`ALLOW_MOCK_FULFILMENT`** exists because no
  fulfilment partner is contracted (DECISIONS: partner is a mock): launching with it means orders are recorded and
  status-tracked but nothing is sent to a printer, so staff must fulfil by hand. Remove the flag when the partner
  driver lands. Consequence: production cannot boot until admin-pipeline adds a real `IMAGE_GENERATOR_DRIVER` value
  (Higgsfield/Together) — deliberate. The seed refuses the dev owner password in production on its own
  (`assertSeedOwnerPasswordAllowed`) even if handed an env that skipped `loadEnv`.
- **Account deletion (ACC-4) vs legal hold (MOD-10): tombstone when a hold or audit history exists (M1-F02/F03).**
  `AccountService.deleteAccount` (`apps/api/src/account/`, `POST /api/account/delete` for customers) refuses while an
  order is open (EC-ACC-01: 409 `open_orders`; scheduled deletion after delivery is not built), ends every session,
  and deletes addresses, carts, wishlists, reviews (+ photos), every upload that is not frozen and the custom designs
  not derived from a frozen upload (+ asset blobs, best effort after commit). Then:
  - if the user has a **frozen upload** or ever **acted in the audit log**, the row is kept as a **tombstone**:
    email `deleted-<id>@deleted.invalid`, name/password/OAuth subs/TOTP blanked, role `customer`, marketing off,
    `disabled_at` + new `deleted_at` set. Frozen uploads keep their row, `scan_results`, moderation cases and any
    design made from them, linked only to the tombstone id, so the held records carry no name, email or sign-in
    identity ("retained and detached from personal data");
  - otherwise the row is hard-deleted. Orders survive either way (tax/chargeback records, `user_id` SET NULL; they
    keep their own email/shipping snapshot).
  The audit row `account.delete` holds ids and counts only; self-service deletion records no actor so it never pins
  the row. Database backstops (migration `20261213250000_platform_m1_review_fixes`): `uploads.user_id` RESTRICT,
  trigger `uploads_frozen_no_delete` (nothing, not even a retention job or a cascade, deletes a frozen upload),
  `designs.owner_user_id` CASCADE (custom designs are the customer's data; the old SET NULL broke
  `designs_custom_has_owner`), `audit_logs.actor_id` RESTRICT (actors are tombstoned, so the append-only trigger is
  never asked to null them). **Open for counsel (MOD-10 procedure):** whether reporting/preservation duties require
  keeping the account's identifiers (not only the report already filed) for a held upload; if so, add a restricted
  legal-hold record written by `deleteAccount` before blanking the row.
- **Client address (M1-F06).** `TRUST_PROXY_HOPS` is replaced by `TRUST_PROXY`, an Express trust list (default
  `loopback`). X-Forwarded-For is believed only when the TCP peer is in the list, so a client hitting the API port
  directly is keyed on its socket address. Production topology Cloudflare -> nginx -> API: never publish the API
  port; set `TRUST_PROXY` to nginx's address; nginx restores the client address and overwrites the header:
  ```nginx
  # one set_real_ip_from per Cloudflare range (https://www.cloudflare.com/ips-v4 and /ips-v6), kept current by a cron job
  set_real_ip_from 173.245.48.0/20;   # ...and the rest of the list
  real_ip_header   CF-Connecting-IP;
  real_ip_recursive on;
  location /api/ {
    proxy_set_header X-Forwarded-For $remote_addr;   # overwrite, never append the client's own header
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_pass http://api:4000;
  }
  ```
  In compose, proxied dev traffic shares the web container's address (dev only).
- **Sign-up limit (M1-F11):** `SIGNUP_MAX_PER_ADDRESS` (10) per `SIGNUP_WINDOW_SECONDS` (1 h). `409 email_taken` stays
  (accepted enumeration trade-off for a shop; sign-in still gives no oracle).
- **Magic links and Google/Apple never create accounts while `SIGNUPS_ENABLED` is off (M1-F05);** existing accounts
  still sign in. The link email is still sent to unknown addresses so the response can't reveal which emails exist.
- **Refresh grace (M1-F13):** a token revoked *by rotation* less than `REFRESH_REUSE_GRACE_SECONDS` (20) ago may be
  presented once more from the same user agent while its family has not been signed out or reuse-revoked; it gets a
  sibling token. A second replay, a replay after the window, from another user agent, or of a signed-out token still
  revokes the whole family. The client should still single-flight refreshes (commerce, web client). Tests run strict
  (`REFRESH_REUSE_GRACE_SECONDS=0` in the root vitest env) except the F13 suite.
- **Custom-outlines switch is enforced on read (M1-F07):** `SettingsService.get/list` return `false` for
  `CUSTOM_OUTLINES_ENABLED` in production while either safety driver is a mock; `customOutlinesAvailable()` is the gate.
- **Signed URLs (M1-F08):** every storage driver refuses lifetimes outside 1 s..168 h; Azure SAS is `spr=https`
  whenever the browser-facing endpoint is https (only plain-http Azurite gets `https,http`).
- **Money at the provider (M1-F12):** `assertValidAmounts` (positive integer unit cents and quantities, non-negative
  integer shipping/tax/discount, at least one line, positive total) and `assertValidRefundAmount` live next to
  `assertNoAdultLines`; every provider calls them.
- **Contracts:** `redirectTo` uses `isSafeRedirectPath` (no `//`, `\`, encoded slashes/backslashes, control
  characters, or another origin; M1-F09). `canReadDesign` is now the complete shopper rule (status `published`,
  publish/schedule time passed, not retired, storefront main, no adult rating; custom = owner unless retired, or
  moderator; the store-owner role no longer reads customers' custom designs, G-36) (M1-F10).

## 2026-12-13 — Commerce: pricing, checkout, orders, downloads, fulfilment (commerce-engineer)

- **Copies pricing semantics:** line = [first copy + additional copy x (copies - 1) + surface surcharge x copies]
  x (1 - volume tier) + supply set x ceil(copies / COPIES_PER_SUPPLY_SET) + custom surcharge (once) + add-ons (each
  id once, M34-F05). The volume tier applies to outline prints on any line with enough copies, not only packs, so a
  single design at 6+ copies on the design page gets the group price (group-pack.md). Tier lookup takes the best
  tier reached, so out-of-order admin settings never shrink a discount (M34-F04). Downloads are always one copy.
  `docs/pricing.md` worked examples are a unit test (`pricing-engine.test.ts`).
- **Legacy columns:** `size_options.second_copy_cents` stays (unused) and `additional_copy_cents` was added and
  back-filled; `format` is nullable on cart and order items. Additive only, per QA M34-F02; drop later in a cleanup
  migration once nothing reads them.
- **Stripe Checkout (hosted page), tax precomputed:** tax is calculated before Pay (CHK-4) with Stripe Tax
  (`tax.calculations`) when the driver is Stripe and `STRIPE_TAX_ENABLED`, otherwise a placeholder state table (dev
  and tests only). The amount goes to Checkout as a "Sales tax" line so the customer pays exactly what we showed;
  after payment the calculation becomes a tax transaction. Promo and shared-supply savings go in as one one-off
  coupon. Two-address orders use the first address for Stripe Tax (the per-shipment split is a placeholder-table
  feature for now). Keys only from env; tests use the mock and `Stripe.webhooks.generateTestHeaderString`.
- **Orders only from verified webhooks (CHK-7):** a `webhook_events` row (unique source + event id) is written in the
  same transaction as the order, so replays are no-ops; the order is built from the checkout-session snapshot the
  customer saw. An amount mismatch creates the order `on_hold` and alerts support instead of refusing money already
  taken. $0 orders (100% promo) skip the provider and complete in the same request (P-R6).
- **CHK-8:** `POST /checkout/sessions` takes the total the customer saw; any difference returns 409 `price_changed`
  with the line changes and new total. The idempotency key is a hash of the cart state, so a double click reuses
  the session (EC-CHK-02).
- **Guest access:** the paying browser gets an HTTP-only `bb_checkout` cookie (hash stored on the session) for the
  confirmation poll; guest order links use an HMAC of the order id (`?t=`), keyed from STORAGE_SIGNING_SECRET with
  domain separation.
- **Downloads stream through the API, not SAS URLs:** DIG-5 needs every download counted against a limit and
  logged, and a SAS URL can be reused uncounted until it expires. Links are HMAC tokens (`/api/downloads/file/:token`,
  TTL `DOWNLOAD_LINK_TTL_HOURS`); the count increments atomically under the limit; refunded orders are refused;
  expired / used-up links redirect browsers to `/download/expired`. Cancel refunds exclude opened downloads (DIG-9).
- **Print files and downloads from the vector master (FUL-1, DIG-2):** the job sends `RenderFileParams` (exact size,
  bleed 0.125 in for print and 0 for download, 300 DPI, line weight from `LINE_WEIGHT_CPT_<SIZE>`, footer ID and
  PDF metadata for DIG-11) to apps/imaging as `render_master`, then a `collect` step waits for both files.
  `PRINT_RENDERER=stub` (default until imaging lands) renders the vector PDF in the API with pdf-lib and no PNG.
- **Worker relays commerce jobs to the API:** the Node worker posts email / fulfilment / print-files jobs to
  `POST /api/internal/jobs/:queue` with `x-bb-internal: INTERNAL_JOB_SECRET`. The API owns Prisma, providers and
  templates, so there is one implementation; 503 means "retry later" (BullMQ backoff); after the last attempt the
  worker reports to `/api/internal/jobs/dead-letter`. In tests `JobsService` only records jobs and suites run them.
- **Fulfilment (FUL-2, FUL-3):** submission is per shipment; after `FULFILMENT_MAX_SUBMIT_ATTEMPTS` failures the
  shipment is dead-lettered, the order goes `on_hold` and support is alerted. Partner webhooks are HMAC-SHA256 over the
  raw body (`x-partner-signature`, `FULFILMENT_WEBHOOK_SECRET`) and idempotent. `print_file_rejected` regenerates the
  files once (EC-FUL-01); `address_undeliverable` holds only that parcel and emails the buyer (EC-FUL-06);
  `content_refused` refunds and opens a catalog moderation case (EC-FUL-02). `paid -> delivered` is refused for
  orders with shipped items (only download-only orders skip production).
- **Gift messages are checked locally, not by the LLM:** plain text, 250 characters, no links or markup; a refusal
  shows as `gift_message_refused`. Cheap, instant and deterministic; an LLM check can be added later.
- **Web client refresh is single-flight across tabs:** `navigator.locks` serialises refreshes and a BroadcastChannel
  tells other tabs a refresh just happened (the refresh token rotates; M1-F13).

## 2026-12-13 — Custom outlines: pipeline, safety and retention (custom-outline-engineer)
- **Baseline converter is our own OpenCV code, deterministic, behind a `Converter` interface**
  (`bb_imaging/custom/converter.py`, `baseline-cv-1`): bilateral smoothing, seeded k-means in Lab, region merging with
  small/sliver/pocket rules, boundaries as 1-px region edges. That edge map is traced to centerline Béziers by the
  shared `bb_imaging/vector/` module (admin-pipeline owns it) and the **SVG is the private design's master**; previews
  and print files render from it per size. Same seed + same photo = same outline; regenerations change the seed. A
  better converter (D6) can replace it without touching the API. 12 MP photo: about 2.7 s for scan + 3 variants
  (tracing about 40 ms per variant), far under the 60 s target.
- **Customer photos never leave our stack (CUS-9):** no Higgsfield, Together or any external `ImageGenerator` on the
  custom path (their terms allow training on inputs). Guarded by a static import test and a runtime test with throwing
  `IMAGE_GENERATOR`/`LLM_CLIENT` spies (API), and a static import test on the Python side.
- **Worker gets storage keys, never bytes or URLs; and refuses to convert without a clearance marker.** The API writes
  `custom/{uploadId}/clearance.json` only after both safety scans pass (or a moderator approves) and deletes it on any
  freeze, refusal or review; the worker checks it and that every key sits under the upload's own prefix (QA #1:
  status is re-checked outside the API). Job payloads carry ids, keys, crop and numbers only.
- **Safety order:** hash match on the original bytes at intake, before anything else touches them; the worker
  normalises (EXIF orientation applied, all metadata stripped, re-encoded JPEG); hash match again plus the classifier
  on the normalised copy; only then `accepted`. Every outline preview is scanned again before anyone sees it (MOD-11).
  A child-with-nudity classifier result runs the same MOD-10 path as a hash match.
- **MOD-10 CSAM path (`LegalHoldService.freeze`):** upload `frozen` (customer only ever sees `generic`, same response
  shape and timing as a normal upload at intake), jobs failed, derived designs retired, account disabled, refresh
  tokens revoked, legal-hold case opened, audit row, clearance removed, report hook called with references only. The
  DB keeps it that way: on top of platform's `uploads_frozen_no_delete`, new triggers refuse changing a frozen upload's
  status/key/owner/timestamps and re-enabling the account, unless the reporting procedure sets
  `SET LOCAL bb.legal_release = 'on'`. Staff never get an image route for a legal-hold case; nobody can decide it in the
  queue. The report hook is a mock until D7.
- **Who sees a photo (G-36, MOD-14):** the customer, and TOTP-verified `moderator`s through a 60 s signed link to the
  normalised copy (never the original), each open audited with IP. The store owner and other staff get 404/403
  everywhere. Customer routes re-read the account (disabled/deleted) on every call instead of trusting the JWT.
- **Print resolution rule:** a size is offered when the crop gives at least 75 px per inch on both sides
  (`CUSTOM_MIN_SOURCE_PPI`), because the outline is redrawn as vectors and doesn't need photo-print resolution; the
  worker's per-size smallest-region check (≥ 12 mm² after rendering at that size's line weight) can lower the max size.
- **Rate limits (MOD-17, NFR-6):** 20 uploads/account/hour, 40/IP/hour, 30 conversions/account/hour; 3 refusals in 24 h
  pause uploads (`rate_limited`); 5 in 7 days open a `repeated_refusals` review case. Constants in
  `custom-limits.service.ts`; move to settings if the owner wants to tune them.
- **Retention (CUS-8):** photo + variants deleted `UPLOAD_RETENTION_DAYS` (30) after upload with no order; while an
  order is open, checked again weekly; after delivery kept 90 days (the promise in flows/custom.md §3; claim window
  G-21 still open, QA assumed 30). The picked outline's SVG is copied to `masters` so deleting the photo never breaks
  an order (EC-CUS-10). Frozen uploads are never selected. Runs hourly behind a Redis lock; a 1-minute tick also flags
  jobs stuck with no worker (customer emailed on recovery) and reconciles missed worker results.
- **Custom designs** are `status=approved`, `audience=couples`, `rating=general`, `publishedAt=null`, slug
  `custom-{id}`, never listed; sizes = printable for the crop AND colourable per the worker; all active mediums.

## 2026-12-13 — admin console and seeding pipeline (admin-pipeline-engineer)
- **Staff guard re-reads the DB:** every `@Roles` route loads the user again for role, disabled and TOTP enrolment, so a demotion or disable takes effect immediately rather than when the 15-minute JWT expires (ADM-11).
- **Review outcomes:** reject → `retired` (+ `retiredAt`, assets purged); send back → `draft`. Approve → `published` when `PUBLISH_ON_APPROVAL` is on and nothing is scheduled in the future, otherwise `approved`. Kids designs need a second approval from a different reviewer. "Hold" means published → approved (taken off the store, not retired).
- **Bulk approval (G-15):** a random sample (`REVIEW_BULK_SAMPLE_SIZE`, default 10) from one collection or category, stored as a single-use Redis token valid for 1 h and bound to the reviewer. Rejects allowed in the sample: zero (`BULK_SAMPLE_MAX_REJECTS = 0`). Any send-back or reject turns bulk off for that batch. Bulk only ever gives the first approval: kids designs still go one by one for the second, also enforced by DB CHECK `design_reviews_bulk_first_only`.
- **Reviews area roles follow the API:** `ADMIN_AREAS.reviews` = moderator + reviewer, because that is what `/api/reviews/moderation` allows. A nav entry the API would 403 helps nobody.
- **Uploads page:** the custom-outline lane's `UploadModerationPage` is mounted instead of a second admin page. It renders only for TOTP-verified moderators. The owner never sees it (G-36).
- **Admin refund idempotency key** = `refund:admin:<orderId>:<refundedSoFar>:<amount>`. A double-click is deduplicated, and a second deliberate partial refund still goes through.
- **Imaging payloads are inline:** catalog tasks pass base64 images in the job and get JSON back, instead of storage round trips. Pipeline images are small, and the worker has no storage credentials for catalog work.
- **Print renders are anti-aliased** (4x supersampling); previews and checks stay binary. **Region-width gate:** the narrowest colourable region must be at least `MIN_REGION_TENTHS_MM` at the smallest offered size (stricter for kids). A size where it is narrower is not offered, and a design with no size left is rejected.
- **Scene blocklist:** applied to LLM-planned scenes before any image call, so a blocked scene never costs a generation (SEED-9).
- **LLM cost:** a small price table per Together model in `apps/api/src/llm`, counted in micros. The seed run stops at `SEED_RUN_COST_CAP_CENTS` and can be resumed.
- **`IMAGE_GENERATOR_DRIVER`** = `mock` (placeholder line art, dev and test default) | `higgsfield` | `together` | `fallback` (the order in the `IMAGE_PROVIDER_ORDER` setting, Higgsfield first). Production refuses `mock` and requires the chosen providers' keys. No real keys exist yet, so provider tests use HTTP mocks. Customer photos never go to any provider; the pipeline only sends text prompts.
- **Custom outlines in commerce:** custom designs are bought only by their owner (the same 404 for anyone else, via
  `canReadDesign`). Their cart thumbnail is a short-lived signed URL, never the public preview path. Print files and
  downloads render from the design's `master` SVG and are deleted `CUSTOM_PRINT_FILE_RETENTION_DAYS` (90) after
  delivery (the claim window in flows/custom.md §3). Commerce owns the purge (it knows the files); the custom lane's
  sweep or a cron triggers it.
- **Print files are rendered by apps/imaging `render_print_file` (2026-12-13, owner rule: every print from the vector
  master, no blur):** the master SVG is read from storage (never sent inline through Redis), parsed with
  `bb_imaging.vector`, and written as (1) a PDF whose strokes are PDF Bézier path operators at the per-size
  `LINE_WEIGHT_CPT_*` width in points, on a page of exactly size + bleed, art fitted and centred with its aspect kept, and
  (2) a 300 DPI PNG rendered from the same vector at the final pixel size (4x supersampled, so only stroke edges
  are grey). The PDF writer is a small hand-written PDF 1.4 emitter (no new dependency; Helvetica for the footer).
  `render_master` (admin-pipeline) is unchanged. `PRINT_RENDERER` defaults to `imaging`; the in-process pdf-lib
  stub remains only for NODE_ENV=test and production refuses it. A re-render deletes the old outputs first so the
  `collect` step cannot pick up stale files.

## 2026-12-13 — Paint night scenery category and line-art prompt v3/v4

- **New couples category `paint-night-scenery`.** Paint-and-sip best-sellers are scenery (city skylines at
  sunset, beach sunsets with palms, lavender fields, mountain lakes, lighthouses, moonlit water). Every existing
  scene puts the couple centre-stage, so the store had none of these. It sits in the Couples collection, not in a
  new people-free collection, because the matrix crosses every couples scene with pairings and a scenery-only
  collection would need a new audience and pairing rules in contracts and the catalog (CAT-7). Scenes keep the
  couple small, silhouetted or seen from behind so the scenery fills the page. Launch target 2,400 → 2,550.
  If the owner later wants pure scenery with no people, that is a separate collection decision.
- **Line-art prompts v3 (default) and v4 (strict retry)** add "no windows, no tiny repeated details".
  Trial 2026-12-13, same skyline prompt: Higgsfield (GPT Image 2.6) passed clean, check and trace (overlap 0.992)
  but was offered only at 16x20 because the small window squares were narrower than MIN_REGION; Together
  FLUX.2 dev was rejected as `shaded`. v1/v2 stay on disk because designs record the template version that made them.

## 2026-12-13 — SIZE-1: every catalog design must print at every size it can be sold at (owner, hardened)

- **Rule.** A candidate passes the vector gate only if it is colourable (narrowest region ≥ MIN_REGION) at every
  *required* size. Required = every active size, minus sizes a compatibility rule always blocks for the design's
  detail level or audience (no medium/format/kit type in the rule; today only `intricate_min_8x10`). Derived from
  the size and rule tables, so a new size added in admin is required automatically. A miss is a normal quality
  reject (`size_not_colourable:<code>`): the row moves to the strict template / next provider within its retry
  budget. Before this, one colourable size was enough, so designs could ship offered only at 16x20.
  `requiredSizes` is optional on `vector_trace`; without it the old "any one size" rule applies (custom outlines).
- **Measure what prints.** The size gate used to stretch the art to each page's exact shape and never turned the
  page for landscape art, so 5x7 was measured on a squashed drawing. One helper (`bb_imaging/sizing.py`) now
  places art for the gate, per-size masters and print files alike: page turned to the art's orientation, art
  scaled uniformly to fit (contain, centred), 16 pt footer band reserved. Sizes whose aspect differs from 4:5
  (5x7, 11x14) get white margins on the short axis rather than cropping.
- **Print files orient too.** `render_print_file` turns the sheet for landscape art; before, a landscape design
  ordered at 16x20 printed at ~64% on a portrait page. The in-process pdf-lib stub (NODE_ENV=test only) is unchanged.
- **Expected cost.** More candidates are rejected (5x7 at 2.5 mm needs regions ~1.3% of the art's width). Watch
  the reject rate on the first real run; MIN_REGION_TENTHS_MM and the prompt (lineart v3/v4) are the levers.

## 2026-12-13 — Transparent line art, real sample art, and SIZE-1 calibration finding

- **Transparent backgrounds are paper.** GPT Image (Higgsfield default) returns line art on a transparent
  background. `_decode` used `convert("RGB")`, which turns transparent pixels black, so half the candidates read as
  a solid black page (`cluttered`, 0.34 mm "smallest region" at every size). It now composites onto white first.
- **Real sample art in the seed.** `prisma/seed-assets/<slug>/` holds a vector master (vector_trace) and a coloured
  example (coloured_example) for 14 of the 63 sample designs, generated with Higgsfield from the lineart v3 prompt.
  The seed uses them when present and placeholder art otherwise. They are development samples, not gate-approved
  catalog designs.
- **SIZE-1 calibration (owner: "choose what's best").** The first measure (narrowest region anywhere) failed all
  14 real outlines: one pocket between fingers removed a whole size. Now, per size: regions under 4 mm² printed are
  pockets and ignored (one dab fills them); the size fails only if a region is narrower than half of MIN_REGION
  (1.25 mm at the default 2.5 mm: no tool fits) or narrow regions cover more than 1.5% of the printed art.
  Constants POCKET_MAX_MM2 / HARD_FLOOR_SHARE / NARROW_SHARE_MAX in bb_imaging/catalog.py; `sizes[].narrowShare`
  is reported per size. On the 14 samples: 4 pass, the size rule now only rejects genuinely busy art (kids rocket
  5.8% narrow at 5x7), and the main remaining reject is open_regions (line gaps that leak paint).
## 2026-12-13 — Sunday Studio v2: editorial palette, tonal scales, elevation and type (ux-designer)
The owner found the running app "too basic" and asked for "better colouring" and a modern, elegant revamp, and
chose to evolve Sunday Studio rather than change brand. v2 keeps the family (ivory, rosewood, aubergine, Fraunces +
DM Sans) and every existing semantic role name, so apps keep compiling and re-skin through `theme.css`.
- **Deeper, warmer values.** Ink goes to deep aubergine `#24172A`, primary to a muted rosewood `#9B3A4F`, the page
  to warm ivory `#FAF5EE` and cards to warm white `#FFFDF9` (pure white on cream read as flat boxes). Marigold becomes
  an antique gold `#C19A57`, restricted to small accents, because a luxe palette needs one quiet metal, not a second
  loud colour.
- **New roles for depth:** `surface-3`, `accent-soft`, and a dusk set (`dusk`, `dusk-raised`, `on-dusk`,
  `on-dusk-muted`, `gold-on-dusk`) for feature bands, footer and announcement bar. Alternating grounds is what fixes
  "every section looks the same".
- **Tonal scales** `rose/plum/gold/sage/sand` 50–900 as CSS variables, so pages can build washes and colour-code
  collections without raw Tailwind colours. Text from a scale is limited to tested pairs.
- **Elevation** `e1–e4`, `frame`, `hairline` (aubergine-tinted, soft); v1 `card/raised/sheet` kept as aliases.
- **Type:** fluid `clamp()` sizes with tight tracking up to `display-xl` (104px), an `eyebrow` style, and Fraunces
  loaded 300–600 with italics for light editorial headlines. Fluid sizes mean one class per role and no breakpoint
  drift between pages.
- **Shape:** chips and badges move from pills to soft rectangles (pills only for buttons); larger card radius.
- **AA holds:** every pair components use is in `tokens.test.ts`, including cream and gold on dusk. Rosewood on dusk
  is only 2.4:1, so the CTA on dusk is the cream `inverse` button by rule.
Spec for the frontend developer: `docs/design/brand-v2.md`.

## 2026-12-13 — UI stack: Radix UI primitives, motion, embla carousel in @bb/ui (ux-designer)
The owner asked for "the best frontend stack" and "high level designs". We keep Vite + React 18 + TS + Tailwind 3
(no framework rewrite: the apps work, and a rewrite buys nothing visible) and upgrade the UI layer in `packages/ui`:
- **Radix UI** (`dialog`, `select`, `tabs`, `tooltip`, `popover`, `radio-group`, `accordion`, `dropdown-menu`,
  `toggle-group`): unstyled, accessible primitives (focus management, keyboard, ARIA) that we theme with our tokens,
  so we stop hand-rolling focus traps and menus. `Sheet` now runs on Radix Dialog with the same props; new `Dialog`,
  `RichSelect`, `Tabs`, `Tooltip`, `Popover`, `Accordion`, `DropdownMenu`, `SegmentedControl`, `SwatchGroup`.
  `OptionGroup/OptionCard` stay native radios on purpose: fieldset/legend semantics and the visible disabled reason
  (CFG-2) are already tested and Radix adds nothing there. Native `Select` stays the default for mobile forms.
- **motion** (Framer Motion, `motion/react`) for reveals, toasts and step transitions, through shared presets derived
  from the motion tokens and a `MotionProvider` with `reducedMotion="user"`. Sheets, popovers and menus animate with
  CSS keyframes on Radix `data-state` instead, which is lighter and needs no JS for exit.
- **embla-carousel-react** for hero/featured rails: small, headless, good touch physics. No autoplay (WCAG 2.2.2).
Dependencies live in `packages/ui/package.json` only; apps get them through `@bb/ui`.

## 2026-12-13 — Commerce: order builder, supplies & extras, several scenes per order (commerce-engineer)
The owner asked for "a proper ordering set up, where during order, they can add suppliers [supplies] and other images".
- **Steps on the design page, state in the URL.** Delivery & size, Medium, Supplies & extras, Add more, Review. The
  step is `?step=` (pushed, so browser back/forward moves between steps); the selection (`size`, `medium`, `kit`,
  `copies`, `set`, `x=id:qty,…`, `xs`) is replaced into the URL after each server quote, so any step is shareable.
  Defaults are a valid kit, so "Add to cart" stays on every step (purchase.md tap budget); the review step is
  optional, not a gate.
- **Extras have quantities; an id is still listed once.** `addOns: [{id, qty}]` on the selection; legacy `addOnIds`
  means qty 1. A repeated id never multiplies the charge (M34-F05 still holds). Frames: one per printed copy; other
  extras at most `ADD_ON_MAX_QTY` (10); never more than stock. The volume tier never discounts extras.
- **Frames fit one size, stored, not guessed.** `supply_items.fits_size_id` (back-filled from the ADD-FRAME-<SIZE>
  SKUs). When the size changes, a frame swaps to the frame with the same SKU stem in the new size, or is removed with a
  message when none fits (no 5 x 7 frame today). Downloads never take extras.
- **Extra supply sets are a count on the Full kit line, not a new line type.** They use the chosen medium and set size
  (upgrade 12 -> 24 colours stays the existing supply-set option), are limited by stock after the included sets, and
  are never removed by the CFG-5 "share one set" answer: sharing only drops the included sets of the other kits.
- **Several scenes = several cart lines, one write.** `POST /api/cart/items/bulk` validates every line against a
  working copy of the cart (same merge rules as single adds; extras add up on merge, and a merge that would break a
  limit stays a separate line) and writes all or nothing. The review step prices the whole order with
  `POST /api/cart/preview`, which runs the real cart computation (promo, CFG-5 prompts with the review's answers)
  on the planned rows and writes nothing, so the browser never adds up prices.
- **Stock of extras is checked across the cart**, not per line, so two lines that each fit the stock but not together
  block checkout with "only N left across your cart" (CHK-8). Supply sets are still checked per line (open).
- **CAT-7 in the picker:** the scene picker searches one audience only (the design page's), so a kids page never lists
  couples designs and vice versa. "Use your own photo" is offered on couples pages only (custom designs are couples
  designs) and follows the server's custom-outlines switch (`/api/custom/config`): off or unknown shows "Coming soon".
  The photo round trip keeps a same-site return path (`isSafeRedirectPath`) in sessionStorage; the custom design page
  renders the same builder, which adds the outline to the same cart and offers "Back to <design>".

## 2026-12-13 — Commerce: order-builder QA fixes (S2-1, S2-2, S3-1, S3-2, S4)
- **Sign-in merge never fails a request and never loses copies.** The guest cart folds into the account cart against a
  working copy (two guest lines matching one account line both add up). A merge that would break a limit (copies,
  extra sets 0..10, add-on limits, stock) keeps the guest line as its own line, as adding it would. Any unexpected
  error is logged and the merge is skipped; the request still answers.
- **Supply sets are stock-checked cart-wide** like add-ons: included sets (only the first kit of a "share" group,
  CFG-5) + extra sets + group-pack sets per SKU; lines that oversell together become `supply_sold_out` and block
  checkout. A bulk add checks its own lines together (add-ons and supply sets) and is refused with 422 when they
  oversell; a single add is still accepted and the cart then blocks checkout (the customer sees why).
- **Order stock decrement is conditional** (`updateMany ... where stock >= n`), so concurrent orders can't drive stock
  negative. The order is created only from a paid webhook, so a short SKU does not refuse the order (that would
  leave money taken with no order): it is held `on_hold` with `stock_short: <skus>` and support is alerted, the same
  path as an amount mismatch. Checkout already refuses carts that don't fit stock (CHK-8).
- **Frame size FK is Restrict + indexed** (migration `20261213280000_supply_fits_size_restrict`): deleting a size a
  frame fits must not silently turn it into a frame offered at every size.

## 2026-12-13 — Storefront restyle (frontend): listing filters in a sheet, uniform mat tiles, no invented social proof
- **Listing filters** moved from a desktop sidebar into a sticky toolbar + Filters sheet (right on desktop, bottom on phones), with the Detail chips inline on desktop (brand-v2 §8.4). Reason: the grid gets the full width for the editorial look; filter state, URLs and behaviour are unchanged.
- **Design tiles** render every outline in a 4:5 mat frame regardless of orientation (object-contain on the mount), so mixed portrait/landscape grids stay even. A designed sketch placeholder replaces the broken-image state when a preview is missing or 404s.
- **No placeholder social proof:** the home trust row lists facts (free shipping threshold, kit contents) instead of stars or quotes until real review data reaches the home API; the footer newsletter form does not pretend to subscribe (no endpoint yet); social links stay hidden until real handles exist.
- **PageShell** (catalog components) is a div, not a second `<main>`: the layout already provides the main landmark.

## 2026-12-13 — Admin print package: files stream through the API, ZIP written in-house
- **What:** the admin order page has a Print package panel. Per item: the print file rendered at the exact ordered canvas size (vector PDF with 1/8 in bleed and a 300 DPI PNG, from the existing FUL-1 render), and a generated colour guide sheet (palette swatches, notes, outline thumbnail, medium tips). Per order: a packing slip (one page per parcel; gift parcels show no prices, CHK-10) and one ZIP with a folder per item, the slip and a README. "Render files" re-queues a missing or failed render without creating a new shipment (reprint still does that).
- **Why stream instead of signed links:** the slip carries the customer's address and the files are paid content. Streaming through `/api/admin/orders/:number/...` keeps them behind the staff session with TOTP (`@Roles` on the orders area), sends `no-store`, and audit-logs every download (`order.files.download`, `order.packing_slip.download`, `order.print_package.download`, ADM-10).
- **Why our own ZIP writer:** PDFs and PNGs are already compressed, so a store-only ZIP (`apps/api/src/common/zip.ts`, about 90 lines with CRC-32) avoids a new dependency for no size cost. No ZIP64; a package is far below 4 GiB.
- **Colour guide data:** read from `Design.colourGuide` (the pipeline's metadata step). The seed now writes sample palettes so dev orders print a real guide; a design with no palette gets a sheet that says so.

## 2026-12-13 — Showcase art: 3 real designs per category, coloured samples generated from the outline
- **Scope (owner, to keep cost down):** 3 published designs per category (20 categories, 60 designs), each with a real Higgsfield outline and a real coloured sample. The other 24 seeded or mock-run designs are held as `approved` (the admin Hold state), not deleted: Catalog → Publish brings any back. Spent 115 credits (53 outlines incl. 7 retries, 62 coloured incl. 1 test and 2 redos). Nothing already generated was regenerated: the 14 existing outlines were kept and only got new coloured samples.
- **Coloured samples are generated from the outline** (Higgsfield `image_references` = the outline job id, or an uploaded PNG for the 14 older designs) with the design's own palette, so the coloured preview, the drawing and the printed colour guide agree. They replace the worker's flat palette fills, which coloured skin purple. The worker still downsizes to 1200 px and watermarks them (CAT-5). A reference PNG must be opaque: a transparent one reads as a black page and the model invents a scene (castle-in-the-clouds); references are rendered from `master.svg` on white.
- **Sizes follow the gate (SIZE-1):** the seed reads `seed-assets/<slug>/gate.json` `offered` and sells a design only at the sizes its master passed (intricate still never 5×7). Some kids designs therefore start at 8×10 or 11×14.
- **Gap bridging capped at level 1:** `clean_lineart` `bridgeGaps` closes near-touching line ends; `sample-art process` tries 0, 0.5, 1 and keeps the first that passes. Level 3 merged lines into blobs and cracked faces, so it is not used. Many kids pages still flag `open_regions` because of deliberate open strokes (closed-eye smiles, tail curls); masters were checked by eye and kept, with a retry only where the art looked wrong or lost the smaller sizes.
- **Coloured samples are not in git:** about 95 MB of PNGs live in a private `seed-assets` container in a dedicated Brush & Blush Azure Storage account (`SEED_ASSETS_STORAGE_CONNECTION_STRING`), uploaded with `sample-art push` and fetched with `sample-art pull` before seeding. Not shared with DocuIntelli: its account key also opens that product’s customer documents. Outlines, gate results and the manifest stay in git (small text, needed by tests); without the PNGs the seed shows the outline as the coloured example.
- **Tooling:** `pipeline/scripts/sample-art.ts` (`manifest`, `todo`, `record`, `process`, `colour`, `report`) and `prisma/seed-assets/samples.json` record prompts, job ids and gate results, so the set can be rebuilt or extended.

## 2026-12-14 — 3 extra woman+man designs per couples category (33 new)
- **Owner request:** each couples category showed one woman+man, one two-women and one two-men design. The owner asked for 3 more woman+man designs per category, with new, varied scenes, and chose to keep the two-women and two-men designs published in their current order. Each couples category now shows 6 (4 woman+man, 1 two women, 1 two men); kids is unchanged at 3.
- **Explicit attributes (`EXTRA_SCENES` in `prisma/seed-data.ts`):** `SAMPLE_SCENES` derives pairing, detail and orientation from a design's position (`n % 3`, `n % 2`), so appending titles there would change the pairing of existing designs. The extras carry their own collection, category, detail (one simple, one medium, one intricate per category), orientation and `pairing: woman_man`, and rank after the existing designs (popularity below them).
- **Same pipeline as the showcase:** outlines and coloured samples (from the outline job id) via Higgsfield, SIZE-1 gate on each master, PNGs in the `seed-assets` Azure container. All 33 masters and coloured samples were checked by eye; no retries were needed. `sample-art manifest` now expects 6 per couples category and 3 per kids category. Spent 66 credits (33 outlines, 33 coloured).

## 2026-12-14 — Curated kits, group kits and an art-only pathway (BUN-1..8)
- **Owner request:** a kit with one artwork is thin value. Offer curated kits per category and across categories, couples and groups only (never kids), couples kits in even design counts with several kit sizes, group kits sized by the number of people, and a clear art-only pathway (prints or downloads, designs from any category) with bundle savings. The starter curation is ours; staff edit it in admin.
- **Savings (the owner left the rule to us):** the art in a kit is cheaper by design count, 2 designs 10%, 4 designs 15%, 6+ designs 20% (admin "Kits" settings; a kit can carry its own %). A couples Full kit includes **one** supply set for the couple instead of one per design, which is most of the saving on a Full kit (4 designs at 8 x 10: $70.20 vs $108 one by one). Group kits keep the group pack tiers (by copies) so a party is priced the same whether it starts from a kit or the group pack builder.
- **Group kits reuse group packs:** a group kit adds a `group_pack` line with `bundle_id` set, so checkout, fulfilment, packing slips and the print package needed no new paths. Couples kits and build-your-own bundles use new `bundle` / `bundle_child` lines with the same parent/child shape (parent: the shared supply set; children: the art), repriced on every cart read like group packs.
- **Couples designs only, enforced three times:** the pricing engine (`priceBundle`), the API (quote, cart, admin) and a database trigger on `bundle_designs` (BUN-8, CAT-7). Kids designs keep their per-design path.
- **Kit sizes take the first N designs in curator order**, so the 2-design kit leads with designs that also print at 5 x 7. A size is offered only when every design in the kit passed it (SIZE-1); otherwise it shows disabled with the reason.
- **The seed creates missing kits only**, so admin edits survive a reseed. A kit is seeded as a draft if any of its designs is not published.
- **A request the server had to change is refused at add-to-cart** (with the quote's message) rather than silently bought at a different size or format.
- **A design moved out of couples leaves every kit** (database trigger `designs_leave_kits`), rather than blocking the move: staff can re-home a design without editing kits first, and no kit can point at a kids design. A kit that drops below its sizes simply offers fewer sizes or stops listing.
- **Build-your-own is art only** (Prints only or Download), enforced by the API, not only the page. Group kits ignore a kit discount (they use the group pack tiers), so admin stores none for them. The kit slugs `build`, `for-design` and `quote` are reserved.

## 2026-12-16 — Production on the Okestra host behind a Cloudflare tunnel
- **Where:** the same Windows host as AffinityEcho, DocuIntelli and Hoops & Wheels, following their pattern: its own
  compose project (`brushblush-prod`), Postgres, Redis and Cloudflare tunnel (`brushblush`), no published ports.
  `docs/deploy.md` is the runbook. Store at getbrushblush.com, admin at admin.getbrushblush.com (host-only cookies, L-20/L-26).
- **Shared with other Okestra products:** the Mailjet SMTP account (sender hello@getbrushblush.com, its own domain
  records) and the Together AI key. **Not shared:** database, storage (Brush & Blush Azure account `brushblush`),
  Stripe, tunnel credentials, JWT and job secrets (generated fresh for production).
- **Owner decisions (2026-12-16):** Stripe in test mode from a Brush & Blush Stripe account until launch (DocuIntelli's
  account would put DocuIntelli on card statements); orders fulfilled by hand from the admin print package
  (`ALLOW_MOCK_FULFILMENT=true`, no partner yet); `STRIPE_TAX_ENABLED=false` until Stripe Tax is configured.
- **DNS needs a zone-scoped token,** not `cloudflared tunnel route dns`: the host's tunnel login is scoped to
  docuintelli.com and would create `getbrushblush.com.docuintelli.com`.
- **Live before payments (2026-12-16, owner: "publish without stripe key"):** new `PAYMENT_DRIVER=none`, allowed in
  production. The store, kits, cart and accounts work; checkout is closed whatever the admin Payments switch says
  (`CheckoutService.paymentsOpen`) and every payment webhook route is 404. Switch to `stripe` with keys to open it.
- **Stripe: the Okestra account shared with DocuIntelli, live (2026-12-16, owner: "use the same stripe information
  from docuintelli").** Supersedes test mode and `PAYMENT_DRIVER=none` the same day. Brush & Blush has its own
  webhook endpoint and secret; every payment carries `metadata.store=brushblush` and the statement suffix
  `BRUSHBLUSH` (statements read `DOCUINTELL* BRUSHBLUSH`, 22 characters). DocuIntelli's webhook ignores our
  sessions because they create no Stripe customer (it logs one line each). The hosted payment page shows the
  account's DocuIntelli branding; a separate Stripe account would fix that and the descriptor. `STRIPE_TAX_ENABLED`
  stays off, so no sales tax is collected yet.

## 2026-12-16 Sizes: 11 x 14 and 16 x 20 for single designs; kits keep 5 x 7 and 8 x 10 (SIZE-2)
- **Owner:** "Update available sizes for all designs to 11 x 14 in and 16 x 20 in. Remove all other size", then "for
  kits you can leave the two smaller sizes".
- **Kits-only, not deleted:** the 5 x 7 and 8 x 10 rows stay active with `kits_only = true`. Kits, group kits and
  art bundles price from `PricingService.catalog('kits')`; the design page, catalogue filters and from-prices, the
  group-pack builder and custom outlines use the `single` scope, which leaves them out. Deleting the rows was not an
  option: assets, carts and past orders reference them (Restrict), and kits still sell them.
- **Designs keep their gate links** to every size they passed (SIZE-1), so a kit at 8 x 10 still checks each design;
  the seeding pipeline still gates all four sizes.
- **11 x 14 is the default.** A single line already in a cart at 5 x 7 or 8 x 10 shows as unavailable and blocks
  checkout; a request for a kits-only size on a single design snaps to the default, like any size a design doesn't
  offer. The 8 x 10 frame is withdrawn (frames are a single-design extra).
- The migration sets the flags and the default on deploy, so production needs no reseed.
