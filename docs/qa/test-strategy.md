# Test strategy

Owner: qa-safety-reviewer · Created 2026-12-13

Companion docs: `edge-cases.md` (what to test), `gate-integrity-plan.md` (how to attack the gate,
separation and PAY-3), `prd-gaps.md` (assumed defaults where the PRD is unclear).

## 1. Priorities

1. Gate integrity (zero adult data to a forbidden context, gate plan §2).
2. Kids/Intimate separation (CAT-7, AGE-10, ANA-3, ANA-4).
3. PAY-3: zero adult lines reach Stripe.
4. Money: integer cents, idempotent webhooks, order snapshots, legal state transitions.
5. Every Phase 1 edge case in `edge-cases.md` automated by M9.

## 2. Tooling

| Layer | Tool | Scope | Where |
|-------|------|-------|-------|
| Unit | **vitest** | Pure logic: pricing, compatibility rules, promo allocation, region strictness, gate-level resolution, state-machine transition table, slug/neutral-name generation, email template rendering (snapshot) | next to code, `*.spec.ts` |
| Integration | **vitest** + NestJS `Test.createTestingModule` + **supertest**; real PostgreSQL and Redis from `docker compose -f docker-compose.test.yml` (Testcontainers acceptable); Azurite for Blob | Every API route; Prisma queries; caching; webhooks; BullMQ jobs run inline | `apps/api/test/**`, `*.int.spec.ts` |
| Gate suite | vitest integration, tagged `@gate` | Endpoint inventory, canary leak scanner, differential 404/timing tests, L-01..L-34 | `apps/api/test/gate/**` |
| PAY-3 suite | vitest integration, tagged `@pay3` | P-01..P-15 against a recording Stripe mock asserting zero calls | `apps/api/test/pay3/**` |
| E2E | **Playwright** (Chromium + WebKit mobile viewport, iPhone 13 and Pixel 7 profiles for STO-2) against the composed stack with mock providers | Flows: browse, configure, cart, checkout, gate, hide-adult, sign-out/back, downloads; network log for pixels/Referer; leak scanner on every response | `e2e/**` |
| Crawler | Playwright spider, tagged `@crawl` | Both domains × contexts C0, C1, C5, C6, following links, sitemaps, robots | `e2e/crawl/**` |
| Contract | zod schemas in `packages/contracts` validated on both sides; a test fails if a response carries fields not in the schema for its context | Over-fetching (L-27) | `packages/contracts/test/**` |
| Static | ESLint rules: `stripe` import only in `StripePaymentProvider`; `prisma.design.*` only inside `CatalogRepository`; no `@azure/storage-blob` outside `AssetModule`. TS: catalog read signatures require `{ storefront, gateLevel }` with no defaults | Systemic scoping (L-21, P-12) | `packages/config/eslint` |
| Accessibility | `@axe-core/playwright` on every page type | NFR-3 (incl. neutral alt text on intimate) | `e2e/a11y/**` |
| Performance | Lighthouse CI (mobile, 4G throttle) on home, collection, design; k6 for checkout queue page | NFR-1, EC-OPS-04 | `perf/**` |
| Image checks | vitest calling the Python worker through its CLI; pytest inside `apps/imaging` | Closed regions, line weight, metadata stripping (L-15), 1-inch check mark (EC-DIG-03), order ID in file (DIG-11) | `apps/imaging/tests/**` |

Mocks required from platform (M1): `PaymentProvider` (Stripe mock that records calls; plus
`MockAdultPaymentProvider`, G-16), `FulfilmentProvider` (with queue depth for EC-OPS-02, reject and
refuse modes), `AgeVerifier` (pass / fail / timeout / malformed), `ImageGenerator` (refuse, shaded
output, cost counter), mail transport capturing messages, geolocation from a test header that the
edge strips in production.

Test naming: `<EC-/L-/K-/P- id> <requirement IDs> <title>`, e.g.
`it('L-04 AGE-3 autocomplete never suggests adult titles to C0/C1')`.

## 3. Seeded fixture set (`prisma/seed/qa-fixtures.ts`)

One deterministic seed (`SEED_PROFILE=qa`) used by integration and e2e. It must cover every
combination below so each gate test is a table-driven loop.

### 3.1 Designs: rating × storefront × status

| Rating | storefront=main | storefront=intimate |
|--------|-----------------|---------------------|
| general (couples) | published, retired, draft, in_review, scheduled-future, near-duplicate pair | **must be rejected** by constraint (default per G-35; revisit if the intimate store carries general designs) |
| kids (each age band 3–5, 6–8, 9–12) | published, retired, draft | **must be rejected** (K-01) |
| adult_sensual | **must be rejected** | published, retired, draft, in_review |
| adult_nude | **must be rejected** | published, retired, draft |
| adult_explicit | **must be rejected** | published, retired, draft |
| custom (is_custom, general) | owned by user A, B; Phase 2 | n/a |

Also: one design in the Sensual category with `adult_explicit` rating (G-26), one main design
pre-configured to be re-rated in tests (L-09), designs covering every size × orientation ×
detail level × medium compatibility case, and every pairing.

Every adult fixture carries canary tokens `QACANARY-<rating>-<n>` in title, description, tags and
slug, and in image metadata and a known pixel pattern (gate plan §3).

### 3.2 Sessions and accounts

| Fixture | Storefront | Gate | Notes |
|---------|-----------|------|-------|
| anon-main | main | 0 | guest cart cookie |
| user-main | main | n/a | same email as user-int-l2 (G-09 / EC-SS-05) |
| anon-int | intimate | 0 | |
| user-int-l0 | intimate | 0 | signed in, no DOB |
| user-int-l1 | intimate | 1 | DOB ≥ 18 |
| user-int-l2 | intimate | 2 | AV mock reference stored |
| user-int-hide | intimate | 2 + `hide_adult` | intimate cart lines |
| user-int-u18 | intimate | flagged under-18 | |
| admin-* | admin | n/a | one per role: owner, content manager, reviewer (opted in / out of Intimate), moderator, support agent; 2FA seeded |

### 3.3 Region rules (RegionRule)

US states (Phase 1): one each for `block`, `level_1`, `level_2`; `adult_shipping_allowed` true/false
crossed with those; plus an **unknown** location and a location/shipping pair where each side is
stricter (EC-AGE-05). Values are fictional test states until legal fills the table.

### 3.4 Commerce

Size/medium/supply prices in integer cents including odd amounts (e.g. 1 999, 333) to catch rounding;
promo codes: percent, fixed, 100%, expired, single-use used, max-uses reached, collection-excluded,
other-storefront (EC-SS-07), killed; supply items in stock / last unit / out of stock; carts for each
session including a guest cart 29 and 31 days old; orders in every ORD-1 status; download orders at
limit-1, at limit, with expired link.

## 4. CI gates

Runs on every pull request. **Blocking** means the merge is refused if it fails.

| Stage | Suite | Blocks merge | Time budget |
|-------|-------|--------------|-------------|
| 1 | Typecheck, ESLint (incl. the import rules), Prettier | Yes | 3 min |
| 2 | vitest unit, all packages | Yes | 4 min |
| 3 | Contract tests | Yes | 2 min |
| 4 | Integration (API + Postgres + Redis + Azurite) | Yes | 10 min |
| 5 | **`@gate` suite** incl. endpoint inventory and canary scanner | **Yes, no skip or retry allowed** | 6 min |
| 6 | **`@pay3` suite** | **Yes, no skip or retry allowed** | 2 min |
| 7 | Money suite (pricing, promo allocation, state machine, webhook idempotency) | Yes | 3 min |
| 8 | Playwright smoke (browse → configure → cart → pay on main; gate pass/fail on intimate; sign-out/back) + pixel/Referer check | Yes | 8 min |
| 9 | Coverage floor: 90% lines on `catalog`, `asset`, `order`, `payment` modules; 100% of routes in the gate inventory | Yes | n/a |

Nightly on `main` (fail = issue raised automatically, severity set by QA): full Playwright suite,
`@crawl` on both domains, timing differential (L-18) with 200 samples, Lighthouse CI, axe, k6 load,
image-worker checks on a sample of real seeded assets, restore-from-backup test (NFR-9, from M9).

Rules:
- A test tagged `@gate` or `@pay3` cannot be marked `.skip`, `.todo` or `test.fixme` without a
  linked QA-approved entry in `tasks/todo.md`; a CI script checks this.
- Flaky tests are quarantined only outside `@gate`/`@pay3`, and only for 48 hours.
- Changing `packages/contracts` re-runs every suite.
- No merge while any severity-1 finding is open against the milestone.

## 5. Per-milestone review checklist (`tasks/review-M<n>.md`)

Each review file lists findings ranked by severity (1 = gate leak, adult-to-Stripe, kids/intimate
mix, money loss, data exposure; 2 = wrong behaviour on a P0 path; 3 = edge case missing or P1 issue;
4 = polish), each with reproduction steps and the failing test added. A milestone is not done while
a severity-1 finding is open.

### Always (every milestone)
- [ ] Every new route is in the gate inventory, with a test, or explicitly marked non-catalog.
- [ ] Requirement IDs in test names and commit messages.
- [ ] No new `stripe`, `prisma.design`, or blob client use outside its module (lint passes).
- [ ] Money is integer cents end to end (DB, contracts, UI formatting only at render).
- [ ] Edge cases for this milestone's phase-1 rows exist and pass (list them in the review).
- [ ] New settings go through the settings registry and audit log, not env-only.
- [ ] DECISIONS.md updated for non-obvious choices; contract changes noted in `tasks/todo.md`.

### M1 Foundation (platform)
- [ ] Schema: `storefront` on every storefront-scoped table; CHECK constraints for rating × storefront (K-01) and rating × payment_route (P-14); RegionRule, AuditLog present; money columns are integers.
- [ ] Storefront resolved from host allowlist only (EC-SS-02); cookies host-only, Secure, HttpOnly, SameSite (EC-SS-09).
- [ ] Mocks per §2, including recording Stripe mock and MockAdultPaymentProvider; intimate context has no Stripe key (EC-SS-10).
- [ ] QA fixture seed (§3) runs; canaries present.
- [ ] Admin 2FA (ADM-11), session revocation (EC-ACC-05), roles (ADM-1).
- [ ] Staging access control and `noindex` (G-27, L-34). Production error bodies have no stack (L-17).

### M2 Catalog (catalog-gate)
- [ ] L-01..L-05, L-08, L-16..L-21, L-27 pass for C0 and C1; differential 404 (EC-AGE-01, EC-SS-01).
- [ ] Search/autocomplete dictionaries scoped per storefront × gate level (EC-AGE-06).
- [ ] Facet counts and totals exclude hidden rows. Neutral slugs for intimate (G-29).
- [ ] Head injection: generic OG and `noindex` on intimate (EC-AGE-02); sitemaps clean.
- [ ] Cache headers and Redis key builders include storefront + gate + region (L-10).
- [ ] Kids routes: no intimate link (K-03, EC-SS-08); no pixels (K-06).

### M3 Configurator and pricing (commerce)
- [ ] EC-CFG-01, compatibility rules disabled-with-reason (CFG-2), CFG-6 kids exclusions.
- [ ] Live price matches server price for every fixture combination (property-based test).
- [ ] Quantity cap (EC-CART-06 / G-22).

### M4 Cart, checkout, payment, emails (commerce)
- [ ] **All P-01..P-15 pass with zero Stripe calls recorded.**
- [ ] EC-CART-01..07, EC-CHK-01..05, EC-CHK-07, EC-SS-06/07; price-change confirm (G-17).
- [ ] Webhooks: signature, idempotency by event ID, replay, out-of-order; orders built from snapshot (P-07).
- [ ] State machine transition table published and every illegal pair rejected (G-28).
- [ ] Promo allocation in cents with no drift (G-31). Totals recomputed on server.
- [ ] Email templates: neutral names/subjects for intimate, no adult images, no kids+intimate mix (L-22, K-04).
- [ ] Downloads: EC-DIG-01/02/05/06/07, signed 24-h links, limits, neutral file names (L-29).

### M5 Age gate and discretion (catalog-gate)
- [ ] Full gate suite for C0–C6 incl. EC-AGE-03/04/05/07/08, EC-ACC-04, EC-OPS-05.
- [ ] Server-side blurred variants only; no reveal URL before tap + gate check (L-14).
- [ ] SAS: `sr=b`, `sp=r`, `spr=https`, TTL ≤ agreed value; adult storage private, no CDN (L-12, L-13).
- [ ] `no-store` + bfcache blocked on intimate (L-11). Recently viewed server-side (G-23).
- [ ] Region rules editable without release, audited (AGE-5, ADM-9); strictness order (G-05).
- [ ] Discreet flag set on every intimate order, neutral descriptor (AGE-8, FUL-9).
- [ ] Gate-integrity production monitor in place (G-11).

### M6 Admin console (admin-pipeline)
- [ ] Re-rating purges every cache and moves storefront (L-09, EC-GEN-06, EC-SS-04, G-08).
- [ ] Role scoping incl. ADM-14 Intimate opt-out (K-10) and support-agent neutral views (G-13).
- [ ] Admin on its own origin; no admin bundle or source maps on shopper domains (L-26).
- [ ] Every admin action audit-logged with before/after (ADM-10); refunds in cents.
- [ ] Support flows: EC-ACC-03, EC-DIG-02 reset, EC-DIG-06 resend.

### M7 Design pipeline (admin-pipeline)
- [ ] EC-GEN-01..08, EC-SEED-01..06.
- [ ] Intimate never bulk-approved (SEED-8); kids second reviewer (MOD-6 vs SEED-7, G-15).
- [ ] Prompt blocklist (SEED-9); prompts stored for audit (MOD-5); adults specified in intimate prompts.
- [ ] Rating classifier output can never publish without human confirmation (MOD-1, MOD-3).
- [ ] Served previews stripped of metadata (L-15); watermark and low resolution (CAT-5).
- [ ] Seeded rows obey storefront constraints; coverage report per storefront.

### M8 Fulfilment (commerce)
- [ ] EC-FUL-01..05, EC-FUL-07, EC-FUL-08 (runbook exists + discreet flag in payload).
- [ ] Only shipped lines go to the partner (DIG-7); print files at size + bleed, 300 DPI (FUL-1).
- [ ] Retries + dead-letter queue (FUL-2); partner webhooks verified and idempotent (G-30).
- [ ] Packing slip neutral for intimate (L-23).

### M9 Launch hardening (all)
- [ ] Every Phase 1 row in `edge-cases.md` automated and passing (60 rows, partial rows with their Phase 1 part).
- [ ] Nightly crawler and timing tests green for 7 consecutive nights.
- [ ] NFR-1 Lighthouse, NFR-3 axe, NFR-6 rate limits incl. G-33 additions, NFR-8 queue page, NFR-9 restore test.
- [ ] Pixel/Referer/CSP check on every intimate and kids route (L-25).
- [ ] Unscheduled rows (G-20) each have an owner decision recorded.
- [ ] Gate-integrity monitor alerting tested end to end.
