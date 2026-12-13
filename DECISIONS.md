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
