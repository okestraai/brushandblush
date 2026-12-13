# Review: Milestone 1 (platform foundation)

Reviewer: qa-safety-reviewer · 2026-12-13 · Scope: commits `9a7127d..7516509` (M1 as committed) plus the
uncommitted auth-guard fix in the working tree (admin-pipeline lane).
Contract reviewed: `tasks/todo.md` "M1 contract", DECISIONS "Platform (M1) choices".

**Failing tests for these findings:** `test/e2e/api/m1-review.qa.test.ts` (QA suite, not part of `npm test`).

```
node scripts/bin.cjs vitest run --config test/e2e/vitest.qa.config.ts test/e2e/api/m1-review.qa.test.ts
```

Result on 2026-12-13: **19 failed, 4 passed** (the 4 passing are 2 baselines and the M1-F04 regression tests;
F04 passes only because of the working-tree guard fix). When a test here starts passing, the owner moves it
next to their code (`apps/api/test/`) and QA deletes it here.

Severity: 1 = privacy/safety leak, legal-hold breach, money loss, admin takeover · 2 = wrong behaviour on a P0
path · 3 = edge case / hardening · 4 = polish.

**Milestone verdict:** M1 is fine for development. It is **not production-ready** until S1 findings F01 and F02
are fixed. Neither blocks Wave 2 lanes from building on the M1 contract.

---

## Severity 1

### M1-F01 Production config guard lets the store boot with mocks and dev credentials
Owner: platform (no active lane; lead to route) · Req: PAY-1, ADM-11, ORD-2, DIG-5, NFR-4

`packages/config` refuses dev JWT/MFA/storage secrets, the OAuth stub and insecure cookies in production, but
accepts every one of these with `NODE_ENV=production`:

| Case | Consequence |
|------|-------------|
| `PAYMENT_DRIVER=mock` (the default) | `MockPaymentProvider.signingSecret` is the public constant `mock-webhook-secret`; anyone can sign a `payment.succeeded` webhook and get a paid order without paying. Today StripePaymentProvider throws, so production would *have* to run the mock |
| `SEED_OWNER_PASSWORD` default `change-me-owner-password` | The seed creates the owner with that password and **no TOTP**; the first person to sign in enrols their own authenticator (`mfa_enrollment_required` → `mfa/setup` → `mfa/enable`) and owns the store |
| `EMAIL_DRIVER=mock` | Auth and order emails silently written to disk |
| `STORAGE_DRIVER=local` | Files on the container filesystem, served by the API |
| `PUBLIC_URL`, `CORS_ORIGINS` on localhost / http | Magic links point at localhost; credentialed CORS to localhost |
| Azure connection string over `http` (Azurite account) | Storage over plain HTTP |
| `PAYMENT_DRIVER=stripe` without `STRIPE_WEBHOOK_SECRET` | Webhooks unverifiable |

Repro: `parseEnv({ NODE_ENV: 'production', <strong secrets>, PAYMENT_DRIVER: 'mock' })` returns a config.
Tests: `M1-F01a..h`. Fix: extend the `superRefine` production block; also refuse to run `prisma/seed.ts` against
production with the default owner password, or make the seed print a one-time enrolment link instead.

### M1-F02 Deleting an account cascades away uploads under legal hold (frozen, MOD-10)
Owner: platform + custom-outline · Req: MOD-9, MOD-10, ACC-4, CUS-8 · see prd-gaps G-37

`Upload.user` is `onDelete: Cascade`. A frozen upload (known-CSAM match, legal hold) and its `scan_results`
disappear the moment the user row is deleted, which is exactly what ACC-4 account deletion will do. The Phase 2
`down.sql` refuses to roll back while frozen uploads exist, so the intent is clear; the FK contradicts it.

Repro: create user → create upload with `status: 'frozen'` → `prisma.user.delete(...)` → upload row is gone.
Test: `M1-F02`. Fix: `onDelete: Restrict` on `uploads.user_id` (and on conversion jobs / moderation cases that
reference frozen uploads), plus an ACC-4 deletion path that anonymises the user row while a hold exists.

---

## Severity 2

### M1-F03 Account deletion fails on constraints (ACC-4)
Owner: platform · Req: ACC-4, ADM-10

- `designs.owner_user_id` is `ON DELETE SET NULL`, but CHECK `designs_custom_has_owner` requires an owner for
  custom designs, so deleting any customer with a custom design throws a raw constraint error.
- `audit_logs.actor_id` is `ON DELETE SET NULL`, but the append-only trigger rejects every UPDATE, so deleting
  any staff user who ever signed in (every staff sign-in writes `auth.staff_sign_in`) throws.

Repro / tests: `M1-F03a`, `M1-F03b`. The e2e teardown already trips F03b (staff fixtures can't be removed).
Fix: decide the deletion model (anonymise vs delete) per table; for audit rows, `ON DELETE NO ACTION` + disable
staff instead of deleting, or let the trigger allow `actor_id → NULL` only.

### M1-F04 Staff session revocation (EC-ACC-05) — fixed in the working tree, regression tests added
Owner: admin-pipeline (in progress) · Req: ADM-1, ADM-11, EC-ACC-05

Known gap at the start of the review: `@Roles` routes trusted the role and MFA flag in the 15-minute access JWT,
so a disabled or demoted staff member kept admin access until expiry, and the owner path was the assigned TOTP
gap. The uncommitted `AccessGuard` now re-reads role, `disabledAt` and TOTP enrolment from the DB on every staff
request. `M1-F04a` (disable → 401) and `M1-F04b` (demote → 403) **pass against the working tree**; move them into
`apps/api/test/auth.e2e.test.ts` with the fix. Still open (S3): customer `@Authenticated()` routes keep trusting
the token for up to 15 min after `disabledAt` (only `/auth/me` re-checks), and there is no "sign out everywhere"
(revoke all refresh families for a user) for support to use.

### M1-F05 Magic link creates accounts while sign-ups are closed
Owner: platform · Req: ACC-1

`SIGNUPS_ENABLED=false` blocks `POST /auth/signup`, but `verifyMagicLink` upserts a user for any email. Repro:
owner turns `SIGNUPS_ENABLED` off → `POST /api/auth/magic-link {email: new}` → verify the emailed token → 200
signed in, user row created. Test: `M1-F05`.

### M1-F06 Login limiter keys on a spoofable or shared address
Owner: platform (deployment) · Req: NFR-6

`clientIp()` uses `req.ip` with `trust proxy = TRUST_PROXY_HOPS` (default 1).
- In compose the API port 4100 is published directly, so `X-Forwarded-For` is trusted from any client. Live
  repro: 12 wrong passwords against `http://localhost:4100/api/auth/signin` with a different `X-Forwarded-For`
  each → 12 × 401, never 429 (the per-pair bucket of 10 is bypassed; only the per-account bucket of 100 holds).
  Through the web proxy (5180) the same attack is correctly blocked at 11.
- In production behind Cloudflare → nginx → API, one trusted hop makes every client look like a Cloudflare edge IP
  unless nginx restores the client address (`real_ip` from `CF-Connecting-IP`). Then per-address buckets are shared
  by everyone behind the same POP.
- Side effect of the per-account bucket: 100 failures from anywhere lock the owner out of sign-in for 15 minutes.

No automated test yet (needs the nginx config, M9). Fix: never publish the API port outside the proxy in
production; nginx `set_real_ip_from` Cloudflare ranges + `real_ip_header CF-Connecting-IP`; a config check that
`TRUST_PROXY_HOPS` matches the topology; consider a softer per-account response for staff (CAPTCHA/backoff) instead
of a hard lock.

### M1-F07 Custom-outlines switch is guarded on write only
Owner: platform → custom-outline · Req: MOD-8, MOD-9, MOD-10

`SettingsService.set` refuses `CUSTOM_OUTLINES_ENABLED=true` in production while the classifier or hash matcher is
a mock, but `get` returns whatever row is stored (row copied from staging, set before a driver was switched back,
or written by SQL). Test: `M1-F07` (fake prisma returns a `true` row in production with mock vendors → reads
`true`). Fix: enforce in `get` too (or in a `customOutlinesAvailable()` helper the custom lane must use).

---

## Severity 3

### M1-F08 SAS URLs allow HTTP and have no TTL ceiling
Owner: platform · Req: DIG-5, CAT-5 · gate plan S-01/S-02

`AzureStorageService.signedUrl` issues `sr=b, sp=r` (good) but no `spr=https`, and signs any `ttlSeconds` the
caller passes (a year works). Tests: `M1-F08a`, `M1-F08b`. Fix: `protocol: SASProtocol.Https` when the endpoint is
https (Azurite stays http in dev), and refuse TTLs above 168 h (the largest registered setting). The new
`AZURE_STORAGE_PUBLIC_ENDPOINT` rewrite (working tree) is sound: it swaps origin + account prefix only, and the
signature covers the path.

### M1-F09 `redirectTo` accepts `/\host` (open redirect once the web app uses it)
Owner: platform (contracts) · Req: ACC-1

`MagicLinkRequest.redirectTo` regex `^\/(?!\/)[^\s]*$` blocks `//evil` but allows `/\evil.example`, which browsers
normalise to `//evil.example`. Not exploitable yet (the verify response doesn't return it), but the web app will.
Test: `M1-F09`. Fix: also forbid `\` and percent-encoded slashes/backslashes, or resolve against the site origin and
compare origins.

### M1-F10 `canReadDesign` says nothing about status
Owner: platform (contracts) → catalog-gate · Req: CAT-1, MOD-3, ADM-5

`canReadDesign` returns `true` for any non-custom design, including draft, in-review, approved-unpublished,
scheduled and retired ones. Its name reads like the complete read rule; the catalog lane has its own `visibility.ts`
predicate, so two rules exist. Test: `M1-F10`. Fix: one exported rule that covers status, `publishedAt <= now`,
`retiredAt`, `isCustom` and ownership, used by both the catalog and the asset service.

### M1-F11 No rate limit on sign-up (NFR-6)
Owner: platform · Req: NFR-6 · prd-gaps G-33

25 sign-ups from one address in a few seconds all succeed (each sends an email). Test: `M1-F11`. Also: `409
email_taken` is an account-enumeration oracle, while sign-in carefully avoids one (S4; accept or use a generic
"check your email" flow).

### M1-F12 Payment provider accepts fractional, negative or zero amounts
Owner: commerce (owns the provider from M4) · Req: PAY-1, money rule

`createCheckout` / `checkoutTotal` accept `unitAmountCents: 19.99`, `-500` or `quantity: 0`. The DB CHECKs catch
negatives on stored rows but not what is sent to the provider. Test: `M1-F12`. Fix: `Number.isInteger` and range
checks in `assertNoAdultLines`'s neighbour, in every provider.

### M1-F13 Refresh rotation logs out every tab on a concurrent refresh
Owner: commerce (web layout/client) · Req: ACC-1

Strict rotation + family revocation on reuse is correct, but two tabs refreshing at once means the second presents a
just-rotated token → whole family revoked → user signed out everywhere. Fix on the client: single-flight refresh
across tabs (`navigator.locks` or BroadcastChannel). Playwright two-tab test to add when the web client lands.

---

## Severity 4 / notes
- `canReadDesign` lets the staff role `owner` read every customer's custom design (photos often show children);
  PRD §12 says "owner and moderators" meaning the design's owner. Raised as prd-gaps G-36.
- `MockPaymentProvider` returns the earlier session for a reused idempotency key even when the amount differs
  (Stripe errors on a parameter mismatch). Commerce tests should not rely on the mock's leniency.
- `JWT_REFRESH_SECRET` is declared and guarded but unused (refresh tokens are opaque).
- The MFA challenge token is reusable for its 5 minutes; TOTP attempts are capped at 10 per user per window, so fine.
- Phase 2 migration adds `uploads.byte_size NOT NULL` without a default; safe only because no uploads existed.
  Lanes adding NOT NULL columns to tables with rows need a default or a backfill.

## Checked and fine
- Cookies: `bb_at` path `/`, `bb_rt` path `/api/auth`, HttpOnly, Secure, SameSite=Lax, host-only (no
  `COOKIE_DOMAIN` set); no tokens in bodies; `Cache-Control: no-store` on auth responses. Verified live via the
  e2e smoke test.
- Refresh tokens: stored as sha256, rotated, conditional revoke closes the double-use race, reuse revokes the
  family, expiry and `disabledAt` checked; staff refresh 12 h.
- TOTP: sealed secret (`v1:` AES-256-GCM), single-use codes (Redis replay key), attempt cap, enrolment audited.
- OAuth links to an existing email only when the provider verifies the email.
- Sign-in: constant-time dummy bcrypt for unknown emails; generic error.
- Rating guards: CHECK `designs_no_adult_rating_mvp`, `order_items_no_adult_rating_mvp`, `isRatingWritable` in
  `DesignIntegrityService`, kids CHECK + composite FKs, custom general-only CHECK; provider refuses adult lines
  (PAY-3 regression P-R1..P-R3 present).
- Error filter: 500s return `internal_error` with no stack; unknown routes return the ApiError shape (smoke test).
- Migrations: every migration has a `down.sql` (test-enforced); Phase 2 down refuses with frozen uploads.
- Local signed URLs: HMAC over container/key/expiry/name, timing-safe compare, key traversal blocked.

## Edge cases for this milestone
EC-ACC-05 (staff part: F04 fixed in tree; customer part open), EC-SS-03 MVP reading (adult rating writes: covered
by `catalog-integrity.test.ts`), EC-SS-09 MVP reading (cookie flags: covered by `auth.e2e.test.ts` and the e2e
smoke test), EC-MVP-07 PAY-3 regression (covered for the mock provider), EC-MVP-09 (F02, F03: failing).
