# Review: M2 catalog, assets, SEO, reviews and wishlists (catalog-gate lane) — in progress

Reviewer: qa-safety-reviewer · Started 2026-12-13 against the **uncommitted working tree** (lane still building).
Files reviewed: `apps/api/src/catalog/*`, `apps/api/src/assets/*`, `apps/api/src/reviews/*`,
`apps/api/src/wishlists/*`, `packages/contracts/src/catalog-gate.ts`, migration `20261213210000_catalog_search`,
the lane's own tests `apps/api/test/catalog.e2e.test.ts`, `reviews-wishlists.e2e.test.ts`.

**Failing tests:** `test/e2e/api/m2-review.qa.test.ts` (vitest, test DB) and `test/e2e/tests/privacy.spec.ts`
(Playwright, live stack; skips until the compose API is rebuilt with the catalog).

```
node scripts/bin.cjs vitest run --config test/e2e/vitest.qa.config.ts test/e2e/api/m2-review.qa.test.ts
cd test/e2e && npx playwright test tests/privacy.spec.ts
```
Result 2026-12-13: vitest **7 failed / 7**; Playwright privacy suite 5 skipped (catalog not in the running image), 1 passed.

**Verdict so far:** the core privacy rule is well built: one `PUBLIC_DESIGN_WHERE` / `PUBLIC_DESIGN_SQL`
predicate on every read (lists, search, detail, similar, home, sitemap, SEO head, wishlists, reviews, previews),
one audience per result set, same 404 for hidden and never-existed slugs, inert watermarked SVG, escaped head
tags. One severity-1 finding (review photos skip CSAM hash matching) blocks this milestone.

---

## Severity 1

### M2-F01 Review photos are stored and shown to staff without known-CSAM hash matching
Owner: catalog-gate (+ custom-outline for the shared scan pipeline) · Req: MOD-8, MOD-9, MOD-10, MOD-14, CAT-10 · prd-gaps G-39

`ReviewsService.submit` accepts up to 4 photos per review from any signed-in customer, runs only the
`ContentClassifier`, stores them in the `uploads` container and lists them (signed URLs) to `moderator` **and**
`reviewer` staff in `/api/reviews/moderation`. The `HashMatcher` is never called, so a known-CSAM image is stored
and displayed to staff, the opposite of MOD-9/MOD-14 and of the DECISIONS rule that uploads are hash-matched before
anything else. Custom uploads are behind `CUSTOM_OUTLINES_ENABLED` (off until vendors exist); review photos are
behind `REVIEWS_ENABLED`, which defaults **on**, with mock vendors.

Repro: add a photo's hash to the mock matcher (`MockHashMatcher.addTestHash`) → POST the review with that photo →
201, photo stored, moderation case opened with the photo visible. Test: `M2-F01`.
Fix: run `HashMatcher.match` before storage; on a match follow MOD-10 (freeze, preserve, report; generic error to the
customer; nothing shown to staff); and keep **photo** reviews off in production while either vendor is a mock (text
reviews can stay on), enforced on read like M1-F07.

---

## Severity 2

### M2-F02 SVG previews carry the full source vector (watermark removable, print at any size)
Owner: catalog-gate (+ admin-pipeline: preview derivatives) · Req: CAT-5, DIG-1, DIG-11

`watermarkSvg` embeds the whole source SVG as a base64 `<image>` and lays a semi-transparent pattern over it.
Decoding the data URI gives the original line art, with no watermark, at unlimited resolution. Since every master is
now an SVG (DECISIONS "Every outline master is a vector"), any SVG that lands in the `previews` container is a free
download. The code comment says production previews are raster, but nothing enforces that.
Test: `M2-F02` (unique path data in the source is recoverable from the served preview). The lane's own test asserts the
base64 payload exists, so it will need updating with the fix.
Fix: rasterise SVG previews server-side (e.g. resvg) at ≤ 1200 px with the watermark burned in, or refuse SVG previews
outside `NODE_ENV=development|test`; never ship vector to shoppers.

### M2-F03 Visibility ignores `publishedAt`, `scheduledAt` and `retiredAt`
Owner: catalog-gate (rule) + admin-pipeline (writers) · Req: CAT-1, ADM-5 · gate plan U-01/U-02

`PUBLIC_DESIGN_WHERE` checks `status = 'published'` only. The schema also has `scheduledAt`, `publishedAt` and
`retiredAt`; no writer uses them yet, so the representation of "scheduled" and "retired" is still open. If the admin
console schedules by setting `published` + a future `publishedAt`, or retires by stamping `retiredAt`, those designs
show at once. Tests: `M2-F03a` (future publishedAt visible), `M2-F03b` (retiredAt set, still visible).
Fix: add `publishedAt <= now()` and `retiredAt IS NULL` to both forms of the predicate (cheap belt and braces), and
write the scheduling rule into the M1 contract so admin-pipeline and catalog agree. Same rule should replace
`canReadDesign`'s missing status check (M1-F10).

### M2-F04 The store-owner role can read every customer's custom outline
Owner: catalog-gate (`AssetService`) + custom-outline · Req: PRD §12, CUS-7 · prd-gaps G-36

`designAssetUrl` treats `role === 'owner'` as a moderator for custom designs and signs any non-print kind (masters
included). PRD §12 reads "owner and moderators", where owner means the design's owner. Custom photos often show
children; access should be the smallest set. Test: `M2-F04`. Fix pending the owner's answer to G-36; default:
moderators only, every staff view audited.

---

## Severity 3

### M2-F05 Disabled customers keep access for up to 15 minutes
Owner: platform (guard) · Req: ACC-4, EC-ACC-05. The staff guard now re-reads the user (M1-F04); `@Authenticated()`
customer routes (wishlist, reviews, later cart/orders/custom uploads) still trust the access JWT. Test: `M2-F05`.

### M2-F06 No rate limit on review submissions
Owner: catalog-gate · Req: NFR-6. 15 reviews with photo slots in a few seconds all succeed (each up to 4 × 8 MB into
storage and a moderation case). Test: `M2-F06`.

### M2-F07 CDN cache keeps retired designs up to ~6 minutes
Owner: catalog-gate · Req: ADM-5, MOD-7 · gate plan U-05. Detail/list responses are `public, max-age=60,
stale-while-revalidate=300`, previews `public, max-age=300`; `AssetService.purge` clears only the in-process cache.
Acceptable for ordinary retirement; not for a takedown or a Couples↔Kids correction. Fix: purge hook (Cloudflare API)
called by the admin retire/re-rate action, or shorter SWR. Test to add when the admin retire endpoint lands (M6).

### M2-F08 Review photos of finished kids pieces may show children
Owner: owner decision → catalog-gate · Req: CAT-10, MOD-8 · prd-gaps G-39. Kids-design reviews will attract photos of
children with their work, published to everyone. Proposed default: photo reviews on kids designs off, or moderators
reject any photo with a face.

---

## Severity 4 / notes
- Shared wishlists show the owner's first name publicly (opt-in by sharing; fine, mention in the share dialog).
- `getOrCreate` wishlist can race into two wishlists on concurrent first use; harmless (oldest wins on read).
- Rejected reviews keep their photos in `uploads/reviews/` indefinitely; add to the retention job (ACC-4).
- Review text isn't run through the `LlmClient` text check DECISIONS mentions; moderation catches it anyway.
- Search: `otherAudienceTotal` returns a count of the other audience's matches, never titles; consistent with CAT-7.

## Checked and fine
- One visibility predicate, used everywhere, with a SQL twin kept in step; `rating IN (general, kids)` and
  `collection_id IS NOT NULL` as belt and braces.
- Hidden designs (draft, in_review, approved, retired, custom) give the same 404 as never-existed (lane test + EC-MVP-01).
- Search uses `websearch_to_tsquery` (no tsquery injection); query params bounded (zod, max 10 multi values, page ≤ 1000).
- Kids/couples: every listing, search, similar, home carousel, Groups view and wishlist split holds one audience;
  Groups ignores kids or hidden designs attached to the view (lane test).
- Assets: public previews only for `preview`/`coloured_example` in `previews` of visible designs; raster previews
  over 1200 px refused; SVG output inert (data-URI image, CSP sandbox, nosniff); custom assets 404 to others;
  print files never signed here.
- SEO head: hidden slugs → 404 + noindex; text escaped; JSON-LD `<`/`>`/`&` escaped; private routes noindex; sitemap
  from the visibility rule; robots disallows private paths and `/api/` except previews.
- Wishlists: only visible designs saved; reads re-filter; share token 144-bit; rotate/revoke work; disabled owner's
  shared list 404.

## Edge cases covered for this lane
EC-MVP-01 (lane test + QA Playwright), EC-MVP-04 (lane tests; Playwright pending deploy), EC-MVP-10 (wishlists done;
reviews pending M2-F01), EC-GRO-04 (open: M2-F01, M2-F08), EC-CFG-01 not this lane.
