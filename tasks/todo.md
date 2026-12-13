# Build plan

## Decisions needed before Milestone 1 (owner)
- [x] D1 Intimate removed from MVP (decided 2026-12-13); storefront column kept, `main` only
- [x] D2 Vite + React SPA with server-side head injection + prerendered collection pages; Next.js storefront only if SEO becomes the main channel (decided 2026-12-13)
- [ ] D3 Image model for Couples + Kids catalog
- [x] D4 Not needed for MVP (no explicit assets)
- [x] D5 Phase 2 (custom outlines, group packs, two-address shipping, gifting, reviews, wishlists) is in the MVP (decided 2026-12-13)
- [x] D8 LLM provider: Together AI, same as DocuIntelli (decided 2026-12-13)
- [ ] D6 Photo-to-line-art approach/model for custom outlines
- [ ] D7 Upload safety vendors: nudity classifier + CSAM hash-matching service (apply early; vendor approval takes time); reporting procedure with counsel
- [ ] Product name and brand tone (UX proposal in docs/design/brand.md: two directions, recommends A "Sunday Studio"; owner to pick)

## Wave 1 (parallel)
- [x] ux-designer: IA, purchase flow, tokens + base components, brand directions (docs/design/: brand, ia, components, flows/, wireframes/; packages/ui; 2026-12-13). Age-gate flow dropped with Intimate, parked in docs/design/deferred/
- [x] platform-engineer: M1 foundation (repo, schema, seed, auth, roles, 2FA, provider mocks, compose) — done 2026-12-13, incl. Phase 2 schema/interface foundation. Contract below under "M1 contract (platform-engineer)". `npm test`: 147 passing.
- [x] qa-safety-reviewer: tag PRD §13 edge cases by phase; write gate-integrity test plan (docs/qa/: edge-cases, gate-integrity-plan, test-strategy, prd-gaps; 2026-12-13)

## Wave 2 (parallel, after the M1 contract is in place)
- [ ] catalog-gate-engineer: M2 catalog + search + kids/couples separation + signed asset URLs (M5 age gate deferred with Intimate)
- [ ] commerce-engineer: M3 configurator + pricing; M4 cart, checkout, Stripe, webhooks, emails, downloads
- [ ] admin-pipeline-engineer: M6 admin console; M7 seeding pipeline + imaging worker; LlmClient (Together AI) per DECISIONS.md
- [ ] ux-designer: UI review of each screen; design page, configurator, cart, admin review queue specs
- [ ] qa-safety-reviewer: review-M2..M7

## Wave 2b (parallel with Wave 2)
- [ ] custom-outline-engineer: upload intake, safety scans, conversion worker, preview/regenerate, private designs, moderation queue, retention jobs (PRD §6, MOD-8..17)
- [ ] commerce-engineer: group pack builder, two-address shipping, gifting
- [ ] catalog-gate-engineer: reviews (moderated) and wishlists with shared link
- [ ] ux-designer: custom upload flow, group pack builder, gifting, reviews, wishlist specs

## Wave 3
- [ ] commerce-engineer: M8 fulfilment against mock partner
- [ ] all: M9 launch hardening (NFR-1..10, rate limits, backups, monitoring, Phase 1 edge cases)

## Contract changes
Requests from ux-designer (2026-12-13). Owners: platform-engineer for contracts/root, commerce-engineer for the pricing and cart endpoints.
- [x] (platform, 2026-12-13: schema column + migration `20261213190000_compat_rule_reason_codes`, seed codes incl. `shared_min_11x14`) **CompatibilityRuleDto**: add `reasonCode` (stable string, e.g. `canvas_min_8x10`) for the `configure_blocked` event, and nullable `format` (KitFormat) + `kitType` so "Shared needs 11×14 or larger" and supply sold-out reasons fit the same rule shape (CFG-2, FUL-5). `reason` stays plain words, ≤ 60 chars; the UI shows it verbatim.
- [ ] **Config quote endpoint** (`POST /designs/:id/quote` or similar), returning for a ConfigSelection: `unitPriceCents`, `totalCents`, the price per kitType for the current size/format (`{ outline_only, full_kit, download }`, null if unavailable) so the three delivery cards sit side by side with their own prices (DIG-1), and per option `{ id, allowed, reason, reasonCode }` for sizes, mediums, formats and supply sets. Also the surface label ("Cold-press watercolour paper, 140 lb (300 gsm)") and ink note for the chosen medium (CFG-1). Spec: docs/design/flows/purchase.md §3.
- [x] (platform, 2026-12-13) **ConfigSelection**: add `supplySet` (12 | 24), shown for full_kit only.
- [ ] **Cart DTO**: per-medium supply de-dup choice `{ mediumId, choice: 'share' | 'each' | null }` (null = unanswered = one set per kit) (CFG-5); per-line `status` (`ok` | `retired` | `supply_sold_out` | `price_changed`) with `previousUnitPriceCents` (CHK-8); per-line promo eligibility (CHK-5).
- [ ] **Order by payment**: `GET /orders/by-payment/:paymentRef` (or equivalent) so the confirmation page can poll every 2 s for up to 30 s until the webhook-created order exists (CHK-7).
- [x] (platform, 2026-12-13: `packages/contracts/src/analytics.ts`, `AnalyticsEvent`) **Analytics event names** as a shared enum in contracts: `view_collection, view_design, configure, configure_blocked, add_to_cart, cart_dedup_prompt, cart_dedup_choice, begin_checkout, checkout_step_complete, pay, payment_failed, search, search_no_results, filter_change, download_file, download_link_reissue, download_limit_reached, sign_in, sign_up, sign_out` (docs/design/ia.md §5, ANA-1).
- [x] (platform, 2026-12-13: web + admin depend on `@bb/ui`, import `@bb/ui/theme.css`, use `Button`; root vitest has a `packages/ui/vitest.config.ts` project, so `npm test` runs the ui suite too) **Root / workspace (FYI, no root edits made by UX)**: `@bb/ui` ships TS source (`main: src/index.ts`, no build step). apps/web should add `"@bb/ui": "*"` to dependencies and `import '@bb/ui/theme.css'` once; its tailwind.config.cjs already picks up `@bb/ui/tailwind-preset` (now a generated CJS file, verified to load). `packages/ui/node_modules` holds a nested vitest 2 left over from the first install; the package now pins vitest ^3.2.7 like the root, so a fresh `npm install` removes it. Root `vitest run` works without a root config (the ui tests declare jsdom themselves); if a root vitest workspace is added, include `packages/ui/vitest.config.ts` as a project.

### M1 contract (platform-engineer, 2026-12-13)
Build against these; changing any of them needs a line in this section.
- `packages/contracts/src/enums.ts` — every enum (string values match Prisma exactly; `apps/api/test/migrations.test.ts` fails on drift). `Storefront` = `main` only.
- `packages/contracts/src/rules.ts` — `isRatingWritable` (no adult ratings), `ratingMatchesAudience` (kids separation), `canReadDesign` (custom = owner + moderators), `isStaffRole`/`roleRequiresTotp`, `ORDER_TRANSITIONS`/`canTransitionOrder` (ORD-1), `formatCents`.
- `packages/contracts/src/auth.ts` — request/response schemas, `AuthResult` union, `AUTH_ROUTES`, `AUTH_COOKIES`. Clients send `credentials: 'include'`; tokens never appear in bodies.
- `packages/contracts/src/catalog.ts` — starter DTOs (`DesignSummary`, `DesignDetail`, `DesignListQuery`, `SizeOptionDto`, `MediumDto`, `SupplyItemDto`, `CompatibilityRuleDto`, `ConfigSelection`, `Page`). Catalog/commerce own the endpoints and may extend.
- `packages/contracts/src/settings.ts` — feature switches + tunables registry (`SETTINGS`, `validateSetting`); `CUSTOM_OUTLINES_ENABLED` defaults off.
- `packages/contracts/src/jobs.ts` — queue names (`email`, `imaging`, `custom-outlines`, `fulfilment`, `print-files`) and payload schemas. Enqueue with `QueueService.enqueue(name, payload)`.
- `packages/contracts/src/taxonomy.ts` — Couples + Kids categories, Groups merch view. `common.ts` — `HealthResponse`, `ApiError`. `analytics.ts` — `AnalyticsEvent`.
- `prisma/schema.prisma` — data model; hand-written CHECKs listed at its foot. All design writes go through `DesignIntegrityService.assertPlacement` (`apps/api/src/integrity/`).
- API seams (inject by token from `apps/api/src/providers/**`): `PAYMENT_PROVIDER` (mock refuses adult lines; signed mock webhooks via `MockPaymentProvider.signedEvent`), `FULFILMENT_PROVIDER` (+ `SHIPPING_RATE_TABLE`), `IMAGE_GENERATOR`, `EMAIL_SENDER` (mock keeps `sent[]` + writes `.data/mail`), `STORAGE_SERVICE` (`signedUrl`; local driver or Azure/Azurite), `CONTENT_CLASSIFIER`, `HASH_MATCHER`.
- Cross-cutting: `@Authenticated()`, `@Roles(...)` (staff + TOTP; owner passes all), `@CurrentAuth()` in `apps/api/src/auth/decorators.ts`; `SettingsService.get(key)`; `AuditService.record(entry, tx?)` for every admin action (ADM-10); throw `ApiException(status, code, message)`; validate bodies with `new ZodPipe(Schema)`.
- Still open for commerce-engineer from the UX list: config quote endpoint, Cart DTO additions, order-by-payment polling. StripePaymentProvider (`PAYMENT_DRIVER=stripe` currently throws by design).
