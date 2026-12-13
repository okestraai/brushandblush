# Brush & Blush — PRD review and stack plan

Reviewed: "At-home colouring kits: product requirements" (Dec 13, 2026, 45 pp).
Foundation: the DocuIntelli codebase (`DocuIntelli-azure`), consumer tier and business tier.

---

## 1. Verdict

The PRD is unusually strong: every requirement has an ID and priority, edge cases are written as
test cases, and the hardest risks (payments, adult content, CSAM handling, kids separation) are
named rather than buried. It is buildable. Before any code, these items need fixing or deciding, because
each one changes the architecture or the launch scope.

### Blocking decisions (decide before Milestone 1)

| # | Decision | Why it blocks | Recommendation |
|---|----------|---------------|----------------|
| D1 | Intimate on the main site or a sister site | Changes domains, auth/cookie scope, merchant accounts, CDN rules, data model (`storefront` column) | **Sister site from day one** (as PRD §14 recommends). Build one codebase, multi-storefront: `storefront = main | intimate`. Stripe reviews what the site *shows*, not only what it charges for |
| D2 | Storefront rendering: SPA (DocuIntelli style) vs SSR | 3,000+ public design pages need SEO, OG tags and LCP < 2.5 s on 4G (NFR-1) | See §3. Keep DocuIntelli's Vite + React SPA plus server-injected meta/JSON-LD and prerendered collection pages, unless organic search is the main acquisition channel, then use Next.js for the storefront only |
| D3 | Image model for the catalog | 600 Intimate designs (200 Explicit) need a model whose licence allows explicit, commercial output. Mainstream hosted APIs refuse | Pick the general/kids model now. Treat Explicit as commissioned art or a separate vetted model; don't let it block launch |
| D4 | Hosting acceptable-use | Azure and Cloudflare acceptable-use terms on sexually explicit content must be confirmed in writing, same as payments and print | Confirm before storing any Explicit assets on the shared DocuIntelli Azure subscription. Use a **separate subscription/storage account** for the intimate storefront regardless |
| D5 | Custom photo-to-outline: Phase 1 or 2 | Biggest safety and moderation build (hash-matching, NCMEC procedure) | Keep it in Phase 2 |

### Inconsistencies in the PRD

1. **P0 items missing from the Phase 1 scope and build order.** EXP-1 (QR session page), EXP-2 (drink
   card), GRO-1 (filmable packaging/referral code) and GRO-2 (referral programme) are P0, but they are not in
   the §3 Phase 1 table or the §15 build order. Either make them P1 or add a milestone. GRO-2 especially
   needs fraud checks, so it isn't small.
2. **Edge cases cover features that aren't scheduled**: hidden-message text filter, challenge entries,
   creator commissions, Intimate gifts. Tag each §13 row with its phase so QA knows what to build now.
3. **CUS-1 says "P0 for Phase 2"** while CUS-2..9 just say P0. Clarify that all CUS P0s are Phase 2 P0.
4. **Definition of done says "spread across every category as set out in section 18"** but launch also
   requires §9 catalog moderation. The seeding counts (3,000) assume Intimate is on the main
   storefront. If D1 = sister site, split the target per storefront.
5. **Age gate level 1 (self-declared) unlocks Sensual content and blurred thumbnails of the rest.**
   Several US states' age-verification laws key on the share of a site's content that is
   explicit, not just on which pages a visitor sees. A sister site makes this much cleaner. Legal
   must fill the region table before Milestone 5, not at launch.
6. **DIG-11 (invisible order ID in every file)** is a real forensic-watermarking problem, not a
   metadata field. A visible footer ID plus PDF metadata is easy for P0; robust invisible marking should be P1.
7. **Payment for the adult route (PAY-4/5)**: Stripe Tax won't cover adult-route orders. The adult
   provider needs its own tax calculation, or the sister site needs a tax service.

### Gaps worth adding

- **Edge-cache safety (critical).** NFR-2/"catalog pages are cached" collides with AGE-1. Any CDN or
  Redis cache must key on gate level, or (simpler) only level-0 responses are cacheable and every
  gated response is `Cache-Control: private, no-store`. A single mis-keyed cache entry breaks
  "gate integrity = 0". Add a requirement and a test.
- **Signed-URL thumbnails at grid scale.** "Expire within minutes" on a 48-tile grid means
  re-signing on scroll/back-navigation. Specify TTL (e.g. 10 min) and a refresh path.
- **Cookie consent and analytics vendor.** ANA-3/4 imply a first-party analytics store. Name it
  (DocuIntelli already has a first-party `analytics.ts` route that can be reused).
- **Shipping-rate source.** CHK-4 needs rates before the fulfilment partner exists. Specify a
  rate-table mock in the `FulfilmentProvider` interface.
- **No team, timeline or budget.** Image-generation cost for ~4,500+ candidates (50% over-generation)
  plus coloured examples should be estimated now. It's an owner decision under SEED-4.
- **Moderation staffing** is an open question but MOD-6 (two reviewers for kids) and SEED-8
  (no bulk approve for Intimate) set a floor: estimate reviewer-hours for 3,000 designs before launch.

---

## 2. What DocuIntelli gives us (reuse map)

DocuIntelli has two tiers, and the **business tier is the better template** for this build: NestJS
modules match the PRD's service boundaries, it uses Prisma (the PRD's choice), zod, and already
does admin two-factor auth.

| PRD layer | PRD recommends | DocuIntelli has | Brush & Blush uses |
|-----------|----------------|-----------------|--------------------|
| Web app | Next.js SSR | Vite 5 + React 18 + TS SPA, served by the API container | Vite + React 18 + TS (see D2) |
| Styling | Tailwind + small component lib | Tailwind 3, lucide-react, zustand | Same, plus a `ui/` package owned by the UX agent |
| API | (in Next.js) | Express 4 (consumer), **NestJS (business)** | **NestJS**, one module per PRD service |
| Database | PostgreSQL + Prisma | Azure PostgreSQL; raw `pg` (consumer), **Prisma 6 (business)** | Azure PostgreSQL + Prisma 6, money in integer cents |
| File storage | S3-compatible, private buckets | `@azure/storage-blob` | Azure Blob: containers `previews-public`, `previews-adult`, `masters`, `uploads`, `print-files`; SAS URLs issued only by AssetModule |
| Jobs | Queue + worker | `node-cron` only, no queue | **BullMQ on the existing Redis** + Node worker; cron stays for scheduled jobs |
| Image pipeline | Python worker | `python/` folder, `anonymizer` container | Python worker container (OpenCV, potrace, Pillow) consuming BullMQ via Redis |
| Auth | Email link/password + Google + Apple, HTTP-only cookies | Custom JWT (bcrypt, jsonwebtoken), Google + Apple, refresh secret, login limiter | Reuse the auth design; move tokens to HTTP-only cookies; add magic link; reuse `otplib` admin 2FA (ADM-11) |
| Payments | Stripe behind `PaymentProvider` | Stripe webhooks, idempotency, payments kill switch (`PAYMENTS_ENABLED`) | Same patterns, plus the PAY-3 route guard and test |
| Email | Transactional service | nodemailer SMTP | Same; templates in repo; neutral-subject variants |
| Rate limiting | NFR-6 | `express-rate-limit` + `rate-limit-redis`, `loginLimiter` | Nest throttler on Redis; port the limiter tests |
| Admin settings | AGE-5 "no code release" | `settingsRegistry` + super-admin-gated settings | Reuse the pattern for region rules and feature switches |
| Audit log | ADM-10 | `admin_audit_log` | Same |
| Deploy | — | docker-compose on an Azure VM, nginx by host, Cloudflare tunnel | Same shape, **separate compose project and DB** (not the DocuIntelli database) |
| Tests | NFR-10 | vitest everywhere | vitest (unit) + Playwright (gate and checkout e2e) |
| Mobile | Not in v1 | Expo 54 app | Not used in v1 (PRD §3); maybe Phase 3 for general catalog |

**Don't copy:** DocuIntelli's root clutter (`tmp_*.js`, stray SQL), the mixed raw-SQL/Prisma split,
or the shared `.env` with 150 keys. Brush & Blush starts with one typed config module validated by zod.

---

## 3. Rendering recommendation (D2)

DocuIntelli's SPA works because its pages are behind a login. A storefront isn't: product pages are the
landing pages. Options, cheapest first:

1. **SPA + server-side head injection + prerender** (stays on the DocuIntelli stack). The NestJS
   server injects `<title>`, meta, OG and JSON-LD per route (DocuIntelli already does this in
   `seoInjection.ts`). Collection and category pages are prerendered on publish. Adult routes get
   `noindex` and a generic OG card server-side (AGE-4). Risk: LCP on low-end phones for design pages.
2. **Vite SSR** for the storefront routes only. Same React components, more plumbing.
3. **Next.js for the storefront**, NestJS API unchanged. The best SEO/LCP, and the one part of the stack
   that differs from DocuIntelli.

Recommendation: start with option 1 behind a clean API boundary, so moving to option 3 later
touches only the storefront app.

---

## 4. Proposed repo layout

```
brush-and-blush/
  apps/
    api/          NestJS: catalog, asset, order, custom, moderation, fulfilment, admin, auth
    web/          Vite + React storefront + account area
    admin/        Vite + React admin console (separate bundle, 2FA, never shipped to shoppers)
    worker/       Node BullMQ worker (emails, partner submission, print-file jobs)
    imaging/      Python worker (line-art clean-up, checks, watermark, vector trace)
  packages/
    ui/           Design system (tokens, components), owned by the UX agent
    contracts/    zod schemas + shared types: the API contract every agent codes against
    config/       Typed env, feature switches
  prisma/         schema.prisma, migrations, seed
  pipeline/       Catalog seeding CLI (SEED-1..9)
  docs/design/    UX agent output: IA, flows, wireframes, component specs
  docker-compose.yml
```
