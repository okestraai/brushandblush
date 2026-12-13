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
