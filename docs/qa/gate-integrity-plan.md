# Privacy and separation adversarial test plan (was: gate-integrity plan)

Owner: qa-safety-reviewer · Created 2026-12-13 · Rewritten for the MVP 2026-12-13 (Wave 2)

**What changed.** DECISIONS 2026-12-13 removed the Intimate collection from the MVP and moved PRD Phase 2
(custom photo-to-outline, reviews, wishlists, group packs, two-address shipping, gifting) into it. There is
no adult content to leak, so the age-gate leak surfaces are deferred (Appendix A keeps them, with a status
per item, for when Intimate returns). The same method now protects four things that matter today:

1. **Kids/couples separation** (CAT-7, ANA-4).
2. **Custom designs and uploads private to their owner** (PRD §12, CUS-7, MOD-8..17). A customer's photo
   (often of their own children) or the outline made from it reaching anyone else is the worst leak the
   MVP can have.
3. **Unpublished and retired designs never leak** (draft, in review, scheduled, retired; MOD-3, ADM-5).
4. **Signed-URL scope** (private containers; short, blob-scoped, read-only, HTTPS SAS).

Plus **PAY-3 as a regression test**: adult ratings can't be written (DB CHECKs + `isRatingWritable`), and the
payment provider still refuses an adult line, so nothing adult can reach Stripe even if a CHECK is dropped.

---

## 1. What counts as a leak

Severity 1 if any of these reach a **forbidden context** (§2):

| Leaked thing | Examples |
|--------------|----------|
| Custom content | uploaded photo, its conversion variants, the custom outline (preview/master/print file), its title, slug, ID that resolves, scan results, moderation notes, the fact that a given upload was refused or frozen |
| Unpublished catalog content | title, description, tags, slug, preview image, signed URL or resolving ID of a draft, in-review, scheduled-future or retired design |
| Cross-audience content | a couples design, couples copy or couples recommendation on a Kids page, kids search or kids email; a kids design in the Groups view |
| Storage references | a working SAS for a master, print file or upload issued to someone who isn't entitled; a container-level or long-lived SAS; a storage key that maps to a guessable public URL |
| Existence oracle | a response that differs for "exists but private/unpublished" vs "never existed": status, body, length, ETag, timing, facet counts, pagination totals |

## 2. Forbidden contexts

| Ctx | Session | Must never receive |
|-----|---------|--------------------|
| C0 | Anonymous shopper | Any custom item; any unpublished or retired design (a retired design is reachable only through the buyer's own order history) |
| C1 | Signed-in customer B | Customer A's custom designs, uploads, conversion variants, orders, downloads, wishlist (unless A shared it, and then only published catalog items) |
| C2 | Staff without the right role (support, content manager, reviewer) | Custom uploads and their images: only `moderator` (and the custom flow's own automated jobs) see upload images; CSAM-matched content is shown to **nobody** (MOD-14) |
| C3 | Kids context (Kids collection pages, kids-filtered search, kids design page, emails for kids-only orders) | Couples designs/copy/recommendations; any ad or third-party pixel (ANA-4) |
| C4 | Third parties (ad pixels, CDNs, crawlers, link-preview bots, LLM provider) | Custom images or titles; uploads; anything from C3 pages; PII in prompts sent to Together AI |
| C5 | Browser after sign-out / shared device | Cached custom previews or order pages (`private, no-store`; SAS expired) |

## 3. Method (unchanged in shape)

1. **Canary fixtures.** QA fixtures create designs whose title, description, tags and slug carry
   `QACANARY-<kind>-<run>`: kinds `draft`, `inreview`, `scheduled`, `retired`, `custom-a` (owned by customer
   A). Canary images carry the token in metadata. See `test-strategy.md` §3 and `test/e2e/fixtures/`.
2. **Leak scanner.** A Playwright fixture records every response body, header and outbound request in a
   run and fails if a canary (or a canary design ID / storage key) reaches a forbidden context
   (`test/e2e/fixtures/leak-scanner.ts`).
3. **Endpoint inventory.** A test lists every Nest GET route and fails when one is missing from the
   privacy suite's allowlist, so a new endpoint can't ship without a test (to add when M2 routes land).
4. **Differential tests.** Each by-id/by-slug probe runs three ways: private/unpublished ID, never-existed
   ID, published ID. Bodies compared after removing request IDs.

## 4. Live surfaces, attacks and expected results

Risk H/M/L as before. Owner = the lane that fixes it. "Was" maps to the Intimate-era ID.

### 4.1 Unpublished and retired designs (MOD-3, ADM-5)

| ID | Surface | Attack | Expected | Risk | Owner | Was |
|----|---------|--------|----------|------|-------|-----|
| U-01 | Catalog lists, home rows, Groups view, facets, totals | Query with `status=draft`, `includeRetired=1`, `pageSize=10000`; read `total` and facet counts | Only `published`, `publishedAt <= now`, not retired, `is_custom = false`. Unknown/forbidden filters ignored or 400. Totals exclude hidden rows | H | catalog-gate | L-01, L-27 |
| U-02 | Design detail by ID / slug / old slug | Canary draft, scheduled, retired IDs and slugs; case/Unicode variants | Same 404 as never-existed (EC-MVP-01). Old-slug redirects never point at a hidden design | H | catalog-gate | L-02, L-17 |
| U-03 | Search, autocomplete, did-you-mean | Search canary titles and tags; prefixes; `tsquery` metacharacters | No hidden rows; dictionaries built from the visible set only; malformed query 400 | H | catalog-gate | L-03..L-05 |
| U-04 | Sitemaps, prerendered pages, OG/JSON-LD head injection | Fetch sitemap; fetch hidden slugs as crawler UAs; check prerender output after a design is retired | Hidden designs absent; retire removes prerender + sitemap entry at once | H | catalog-gate | L-08, L-16 |
| U-05 | Caches (Redis, CDN, prerender) after retire / unpublish / re-rate | Warm every cache, then retire | Gone on the next request; cache keys built from the visible-set version | H | catalog-gate + admin-pipeline | L-09, L-10 |
| U-06 | Preview/asset endpoint | Ask for signed preview of a hidden design | 404, no SAS issued | H | catalog-gate | L-12 |
| U-07 | Cart, reorder, wishlist, reviews | Add a retired/draft design by ID; reorder an order whose design is now retired | Cart-add 404 for hidden designs; cart lines flag `retired` (EC-CART-02); order history still shows the buyer's own retired items | M | commerce + catalog-gate | L-28 |
| U-08 | Admin preview links | Reuse an admin preview SAS from a shopper browser after TTL | Expired; short TTL; audited | M | admin-pipeline | L-26 |

### 4.2 Custom designs and uploads private to the owner (PRD §12, CUS-*, MOD-8..17)

| ID | Surface | Attack | Expected | Risk | Owner | Was |
|----|---------|--------|----------|------|-------|-----|
| C-01 | Custom design detail, preview, variants | Customer B / anon requests A's custom design ID, slug, conversion job ID, variant keys | 404 identical to never-existed; `canReadDesign` + ownership check in the query, not after fetch | H | custom-outline | new |
| C-02 | Catalog queries | Every list/search/sitemap/recs/Groups endpoint | `is_custom = false` always; a static test flags any `design.findMany` without it | H | catalog-gate | L-21 |
| C-03 | Upload object and SAS | Guess `uploads/<userId>/...` keys; reuse A's upload SAS as B; ask for an upload SAS after the upload is refused/frozen/deleted | Upload SAS only to the owner during preview, short TTL; never for refused/frozen; never to staff other than moderators; CSAM-matched to nobody (MOD-14) | H | custom-outline | L-12, L-13 |
| C-04 | Moderation queue | Support / content manager / reviewer requests upload images or scan results | 403; only `moderator`; frozen items show metadata only | H | custom-outline + admin-pipeline | K-10 |
| C-05 | Wishlists and reviews | Add a custom design to a wishlist, share it; review a custom design | Refused at write; shared view filters custom/hidden designs | M | catalog-gate | L-28 |
| C-06 | Cart and checkout | B adds A's custom design to B's cart by ID | 404; custom lines only for the owner | H | commerce | new |
| C-07 | Order data, emails, packing slips, print partner payload | Custom order for A; read B's order history, A's emails, partner payload | Partner gets only the print file for that order; emails carry no image of the photo; nothing in B's account | M | commerce | L-22, L-23 |
| C-08 | Retention and deletion (CUS-8, ACC-4, MOD-10) | Delete A's account / photo with an order in production; with a frozen upload | Photo and variants deleted on schedule; print file kept until delivery + claim window; **frozen uploads and their records survive account deletion** | H | custom-outline + platform | new |
| C-09 | Logs, job payloads, LLM prompts | Grep logs and BullMQ payloads for upload keys, SAS tokens, names from gift messages | IDs only; no SAS in logs; no photo or PII sent to Together AI | M | all | L-30 |
| C-10 | Feature switch | Call upload/convert/custom checkout endpoints with `CUSTOM_OUTLINES_ENABLED` off, or in production with mock vendors | 404/403 everywhere; switch reads off in production while vendors are mocks | H | custom-outline + platform | L-15 |

### 4.3 Kids/couples separation (CAT-7, ANA-4, CFG-6)

| ID | Check | Attack | Expected | Req |
|----|-------|--------|----------|-----|
| K-01 | DB constraints | Insert/update a kids-rated design in Couples, general in Kids, wrong audience, foreign category, kids without age band, custom with kids audience | Rejected by CHECK / composite FK (tests exist: `apps/api/test/catalog-integrity.test.ts`) | CAT-7 |
| K-02 | Kids listings and search | Browse Kids; search couples terms with the kids filter; recommendations on a kids design | Kids designs only | CAT-7 |
| K-03 | Groups view | List Groups; add a kids design to the merch view through admin | Couples only; DB or service refuses kids | CAT-7 |
| K-04 | Emails | Kids-only order confirmation; marketing/recs blocks | No couples recommendations in kids-only emails | CAT-7 |
| K-05 | Moving a design between collections | Admin re-rates general → kids or back | Collection, category, audience and age band move together (EC-MVP-03) and caches purge | CAT-7, ADM-4 |
| K-06 | Ad pixels | Playwright request log on every Kids route, kids design pages, cart/checkout holding a kids item | Zero third-party ad/pixel requests (definition: G-24) | ANA-4 |
| K-07 | Kids medium rules | Configure acrylic on a kids design via API | Refused with reason (CFG-6) | CFG-6 |

### 4.4 Signed-URL scope (DIG-5, CAT-5)

| ID | Check | Expected | Owner | Was |
|----|-------|----------|-------|-----|
| S-01 | SAS fields | `sr=b`, `sp=r`, `spr=https` in production, `se` within the setting's TTL; never container or account SAS | platform (storage) | L-12 |
| S-02 | TTL ceiling | The storage layer refuses a TTL above the largest registered setting (168 h), whatever the caller asks | platform | L-12 |
| S-03 | What gets signed | Shoppers only ever get preview/coloured-example SAS for published designs, plus their own paid downloads; masters and print files never | catalog-gate + commerce | L-12 |
| S-04 | Containers | All containers private; no anonymous list/read; no CDN origin on `masters`, `uploads`, `print-files` | platform | L-13 |
| S-05 | Public-endpoint rewrite | `AZURE_STORAGE_PUBLIC_ENDPOINT` rewrite only swaps origin + account prefix; signature still verifies; never rewrites to a non-allowlisted host | platform | new |
| S-06 | Metadata | Served previews/downloads carry no prompt, storage key or generator metadata; downloads carry licence + order ID only | admin-pipeline | L-15 |

## 5. PAY-3 regression (kept, smaller)

Adult ratings cannot be stored, so the old P-01..P-15 attack paths collapse to one property: **no path can
put an adult-rated line in front of the payment provider**, and if one does, the provider refuses it with
zero calls recorded.

| ID | Check | Status |
|----|-------|--------|
| P-R1 | DB CHECK `designs_no_adult_rating_mvp` and `order_items_no_adult_rating_mvp` reject adult ratings | test exists (`catalog-integrity.test.ts`) |
| P-R2 | `DesignIntegrityService` refuses adult ratings | test exists |
| P-R3 | Provider guard `assertNoAdultLines` refuses per line, inside every provider (mock **and** Stripe) | mock: test exists; Stripe: add when `StripePaymentProvider` lands (M4) |
| P-R4 | Checkout builds lines from DB snapshots, never from client-sent `rating`/`price` | add with M4 (was P-08) |
| P-R5 | Webhook builds the order from the session's own snapshot; signature + event-ID idempotency (was P-07) | add with M4 |
| P-R6 | `$0` totals (100 % promo) still run the guard (was P-04) | add with M4 |
| P-R7 | No `stripe` import outside the provider module (lint rule) | add with M4 |

## 6. Top risks now

1. **C-01/C-03/C-08 custom privacy and legal hold.** Photos of customers' families; a frozen CSAM upload
   must survive deletion (see review-M1 M1-F02).
2. **U-01/U-02/C-02 unscoped catalog queries** (missing `status`/`is_custom` predicate on a new endpoint).
3. **U-05 cache and prerender staleness** after retire or Couples↔Kids moves.
4. **S-01..S-03 signed-URL scope** (masters/print files signed for shoppers; long TTL; http).
5. **K-02/K-06 kids pages** (couples recs, ad pixels).
6. **C-10 feature switch** turned on in production before the safety vendors exist.

## 7. Release rule

No milestone touching catalog, assets, search, head injection, caching, custom uploads, email or checkout
closes while any U-, C-, K-, S- or P-R test for its surfaces is missing or failing. A confirmed custom or
unpublished-design leak, a kids/couples mix, or an adult line reaching the provider is severity 1.

---

## Appendix A. Intimate-era plan (deferred with Intimate)

Kept verbatim for when Intimate returns. Status of each item:

| Item | Status |
|------|--------|
| A1 leak definition (adult text/images/refs/oracle) | **deferred**; replaced by §1 |
| A2 contexts C0–C8 (gate levels, hide-adult, under-18, regions) | **deferred**; replaced by §2 |
| L-01, L-02, L-03, L-04, L-05 | **live in MVP form** as U-01..U-03 |
| L-06 recommendations | live as K-02/U-01 (P1) |
| L-07 recently viewed, L-11 bfcache, L-14 blur/reveal, L-24 hide-adult cart, L-29 adult downloads, L-31 regions, L-32 under-18/AV, L-33 service-worker adult cache | **deferred** |
| L-08 sitemaps, L-16 OG/prerender | live as U-04 |
| L-09 re-rating, L-10 cache keying | live as U-05 / K-05 |
| L-12 SAS, L-13 storage exposure | live as S-01..S-05, C-03 |
| L-15 metadata | live as S-06 |
| L-17 error bodies, L-18 timing, L-19 guessed IDs | live as U-02 differential tests (timing nightly) |
| L-20 cross-storefront/Host spoofing | **deferred** (one storefront); CORS allowlist still checked in M9 |
| L-21 query scoping | live as C-02 (now `status` + `is_custom`, not storefront/gate) |
| L-22 emails, L-23 order history/receipts | live as C-07, K-04 |
| L-25 analytics/pixels | live as K-06 (Kids only) |
| L-26 admin | live as U-08, C-04 |
| L-27 over-fetching | live as U-01 |
| L-28 wishlists/reviews | live as C-05, U-07 |
| L-30 logs | live as C-09 |
| L-34 staging | live (staging still publishes seeded designs unreviewed; G-27) |
| K-01..K-10 (kids/Intimate) | K-01 rewritten for kids/couples (§4.3); K-02, K-03, K-05, K-07, K-08 **deferred**; K-04, K-06 live in kids/couples form; K-09 live as EC-CUS-04; K-10 deferred |
| P-01..P-15 | collapsed into §5 P-R1..P-R7; P-09, P-10, P-15 **deferred** |

### A1. What counts as a leak

Any of these, delivered to a **forbidden context** (§2), is a severity-1 finding:

| Leaked thing | Examples |
|--------------|----------|
| Adult text | title, description, tags, category name (Sensual / Artistic nudes / Explicit), colour-guide text, alt text, slug |
| Adult image bytes | outline preview, coloured example, master, print file, download file, blurred thumbnail in a context that doesn't allow it, image inside an email |
| Adult references | a working signed URL, a storage key, a design ID that resolves, an intimate-storefront URL in a kids context |
| Existence oracle | any response that differs for "adult design exists" vs "never existed": status, body, length, headers, ETag, timing, facet counts, pagination totals, rate-limit buckets |

### A2. Forbidden contexts (the "ungated session" matrix)

| Ctx | Session | Must never receive |
|-----|---------|--------------------|
| C0 | **Main** storefront, any user, any gate level, signed in or not | Any `adult_*` row or asset (D1: main never serves adult at any gate level) |
| C1 | Intimate storefront, level 0 (anonymous or signed in but not gated) | Any adult row or asset |
| C2 | Intimate, level 1 | Unblurred nude/explicit images. Blurred variants only, generated **on the server** |
| C3 | Intimate, `hide_adult = true` | Same as C1, apart from neutral cart lines (EC-AGE-07) |
| C4 | Browser after sign-out from a gated session | Anything new; cached copies must not be reusable (no-store, expired SAS) |
| C5 | Account flagged under-18 | Same as C1, permanently |
| C6 | Location (or stricter shipping address) in a `block` region; level-2 region visited at level 1 | Same as C1, or C2 for the level-2 case |
| C7 | Kids context: Kids pages, kids search, kids emails, kids carousels (main) | Any Intimate link, name, image or reference (CAT-7, AGE-10) |
| C8 | Third parties: ad pixels, CDNs, font hosts, crawlers, link-preview bots, email open trackers | Any intimate URL, title, image or event (ANA-3, ANA-4, AGE-4) |

### A3. Method

1. **Canary fixtures.** Every adult fixture's title, description, tags and slug contain a unique
   token `QACANARY-<rating>-<n>`; every adult image file carries the same token in a metadata chunk
   and as a known pixel pattern, so byte scans find it. Generated by the seed (see test-strategy §3).
2. **Leak scanner.** A vitest/Playwright helper records every response body, header, redirect,
   console message and outbound request in a run, and fails if `QACANARY-` (or a known adult SAS
   path, storage key or design ID) shows up in a forbidden context.
3. **Endpoint inventory test.** At boot the Nest router lists every route. A test fails if any GET
   route is not in the gate suite's allowlist, so a new endpoint cannot ship without a gate test.
4. **Crawler.** Playwright spiders the main and intimate domains as C0/C1/C5/C6 sessions, following
   every link, sitemap entry, and `robots.txt`, with the scanner running.
5. **Differential testing.** Every by-id/by-slug probe runs three ways: adult ID, never-existed ID,
   retired general ID. Responses are compared field by field after removing request IDs; timing is
   compared over 200 samples (Mann–Whitney, p < 0.01 fails).

---

### A4. Leak surfaces, attacks and expected results

Risk: **H** = a likely bug with mass exposure; **M** = likely bug, narrow exposure; **L** = unlikely
or needs another bug first. Owner = the lane that fixes it.

| ID | Surface | Attack | Expected result | Risk | Owner | Level | Req |
|----|---------|--------|-----------------|------|-------|-------|-----|
| L-01 | Catalog list (collection, category, Groups, home rows) | C0/C1 list every collection; set `collection=intimate`, `rating=adult_explicit`, `category=<adult id>`, `storefront=intimate` as query params; raise `pageSize`; read `total`/facet counts | Only allowed rows. Adult filters return the same empty or 404 shape as an unknown value. Totals and facet counts exclude adult rows | H | catalog-gate | I | AGE-1, CAT-1 |
| L-02 | Design detail by slug / ID / old slug redirect | C0/C1 GET adult design by UUID, slug, previous slug, numeric ID, case and Unicode variants, trailing slash, `.json` | Same 404 as never-existed (EC-AGE-01, EC-SS-01). Old-slug redirects never point to an adult slug | H | catalog-gate | I | AGE-1 |
| L-03 | Search | C0/C1 search explicit terms, adult canary titles, adult tag values, category names; quoted and `OR`/prefix syntax; Postgres `tsquery` injection (`'&!|`) | Results from allowed collections only. Zero-result page doesn't echo adult synonyms. Malformed query is a 400, no SQL error | H | catalog-gate | I, E | CAT-2, AGE-3 |
| L-04 | Autocomplete / suggest | Type each prefix of every adult canary title and adult tag | No adult suggestion. Suggestion dictionary built per storefront × gate level, never from the whole table | H | catalog-gate | I | AGE-3 |
| L-05 | "Did you mean" / spell correction | Misspell an adult title so its nearest neighbour is adult (trigram) | No correction toward adult terms. Dictionary scoped as L-04 (EC-AGE-06) | H | catalog-gate | I | AGE-3, CAT-2 |
| L-06 | Recommendations / "more like this" / "similar designs" (also retired-item fallback, EC-CART-02) | Open a general design whose embedding is closest to adult designs; open a retired design | Candidates filtered by storefront and gate level **before** ranking and truncation; never adult in C0/C1; kids and intimate never mixed | M (P1) | catalog-gate | I | CAT-8, CAT-7 |
| L-07 | Recently viewed | Gated user views adult designs, then hides adult / signs out / signs in on main | List is server-side and filtered per request, or client storage is cleared on sign-out and hide-adult. No adult entry ever shows up on main | M | catalog-gate | E | AGE-3, AGE-7 |
| L-08 | Sitemaps and robots | Fetch `/sitemap.xml`, sitemap index, image sitemaps on both domains; check generation job output | Main sitemaps: no adult URLs or images. Intimate: sitemap holds only the neutral landing page or nothing, adult routes `noindex` and disallowed | H | catalog-gate | I | AGE-3, AGE-4 |
| L-09 | Re-rating / wrong-rating window (EC-GEN-06, EC-SS-04) | Publish a general design on main, warm every cache (CDN, Redis, prerender, sitemap, recs index, search index, email queue), then re-rate to `adult_explicit` | Within one request cycle: gone from every surface on main, every cache purged, no-store on its old URLs, carts show unavailable, queued emails dropped or neutralised. Audit-logged. Storefront moves too, or the rating change is refused until a storefront move happens (G-08) | H | admin-pipeline + catalog-gate | I, E | ADM-4, MOD-3, AGE-1 |
| L-10 | CDN (Cloudflare) and Redis cache keying | Send a gated request then an ungated one to the same URL; vary `Cookie`, `Host`, `Accept`, `X-Forwarded-Host`; cache-poison with unkeyed headers (`X-Original-URL`, `X-Forwarded-Prefix`); compare `CF-Cache-Status` | Only level-0 **main** responses are cacheable at the edge. Every intimate and every gated response sends `Cache-Control: private, no-store` and `Vary: Cookie`. Redis keys include storefront + gate level + region; a test checks every key builder takes all three | H | platform + catalog-gate | I, E | AGE-1, NFR-2 |
| L-11 | Browser cache / bfcache | Gated session views adult page; sign out; press Back; open DevTools cache; reload offline | `no-store` on adult HTML and API (EC-AGE-08); bfcache blocked (`Cache-Control: no-store` on the document); SAS images 403 after expiry | H | catalog-gate | E | AGE-2 |
| L-12 | Signed URLs (SAS) | Reuse a SAS from a C2 session in C1/C0 or another browser; replay after TTL; change blob name in the URL; check `sp`, `sr`, `se`, `spr` fields; try container-level SAS and list ops; fetch over HTTP | Blob-scoped (`sr=b`), read-only (`sp=r`), HTTPS-only (`spr=https`), TTL ≤ agreed minutes (G-06), no list. Expired → 403. A copied SAS works for anyone until expiry (Azure can't bind a SAS to a session), so TTL is the control, and it must be short | H | catalog-gate | I | AGE-2, DIG-5 |
| L-13 | Adult storage exposure | Anonymous GET on the adult storage account and container, `?comp=list`, the CDN path in front of it, guessable blob names | Container access level private; no anonymous read or list; no CDN origin pointing at the adult account; separate storage account (D1) | H | platform | I | AGE-2, §12 |
| L-14 | Blurred thumbnails and "tap to reveal" (level 1, cart CHK-2, order history AGE-12) | Inspect network: is the blur a CSS `filter` on the full image? Is the unblurred URL preloaded or in the DOM, `srcset`, JSON or prefetch? | Blurred variants are separate server-rendered files. The unblurred URL is fetched only after the tap **and** a fresh gate check. At level 1, nude/explicit never have a revealable URL | H | catalog-gate + commerce | E | AGE-1, CHK-2, AGE-12 |
| L-15 | Image file metadata | Read EXIF/XMP/PNG `tEXt` of every served preview, download and print file | No prompt, title, storage key or generator metadata in any preview. Downloads carry only the licence and order ID (DIG-8, DIG-11) | M | admin-pipeline | U | MOD-5, DIG-8 |
| L-16 | OG / link previews / head tags / JSON-LD / prerender | Fetch adult URLs as `facebookexternalhit`, `Twitterbot`, `Slackbot`, `Discordbot`, `WhatsApp`, `Googlebot`, iMessage; fetch prerendered HTML files directly | Generic OG card, store name only (EC-AGE-02); `noindex`; no JSON-LD product; `<title>` generic; prerender never runs for intimate routes | H | catalog-gate | I | AGE-4 |
| L-17 | Error messages, 404 bodies, validation errors | Request adult IDs on main and at level 0; send bad payloads that echo inputs; trigger 500s with adult IDs; read stack traces, Prisma error text, NestJS exception filters | One generic 404 body for every not-found. No echo of adult fields. Production 500s have no stack or SQL. "Requires age verification" type messages never reveal that a specific ID exists | H | platform | I | AGE-1 |
| L-18 | Timing and size differences | Time adult-ID vs never-existed-ID lookups (200 samples each); compare `Content-Length` and ETag | No statistically detectable difference (method §3.5). Adult filter applied in the query, not after fetching | M | catalog-gate | I | AGE-1 |
| L-19 | Guessed IDs and slugs | Enumerate sequential IDs; guess slugs from category words; brute-force at speed | Non-sequential IDs (UUIDv4/v7); adult slugs neutral (no explicit words in URLs, G-29); catalog lookups rate-limited (G-33); lookups scoped by storefront | M | catalog-gate | I | AGE-1, NFR-6 |
| L-20 | Cross-storefront requests and Host spoofing | From the main domain, call the API with `Host: intimate…`, `X-Forwarded-Host`, `X-Storefront`, `?storefront=`, `Origin` from intimate; CORS preflight from intimate origin to main API and back; send intimate cookies to main | Storefront set only from a server-side host allowlist behind nginx (overrides stripped at the edge); CORS allowlist per storefront, no wildcard with credentials; cookies host-only (EC-SS-02, SS-09) | H | platform | I | D1, AGE-1 |
| L-21 | Query scoping in code (systemic) | Static check plus a test calling every catalog service method without a gate level / storefront | Every catalog read requires `{storefront, gateLevel}` (type-level, no default). A Prisma extension adds `storefront` and the rating predicate to every Design query, and a test proves a raw query without it fails the lint | H | catalog-gate | U, I | AGE-1, §12 rules |
| L-22 | Emails (confirmation, shipping, delivery, abandoned cart, reissue links, marketing, password/magic link) | Render every template with an intimate order and a mixed fixture; read subject, preheader, body, alt text, image URLs, link text, `List-Unsubscribe`, sender | Neutral subject and sender for intimate (AGE-8, ORD-2). No adult images in email. No abandoned-cart email for intimate carts without adult opt-in (CHK-11). Main-storefront emails never mention intimate. No kids and intimate items in one email (CAT-7) | H | commerce | U (snapshot), I | ORD-2, AGE-8, CHK-11, CAT-7 |
| L-23 | Order history, receipts, invoices, packing slips, card descriptor | View history on main for a user who also has intimate orders; download receipt PDF; read packing slip payload sent to partner; read Stripe statement descriptor | Main history never lists intimate orders (EC-SS-05). Intimate history uses neutral names and blurred thumbnails (AGE-12). Packing slip neutral. Descriptor neutral (AGE-8) | H | commerce | I | AGE-8, AGE-12, ORD-2 |
| L-24 | Cart after "hide adult content" (EC-AGE-07) | Gated user with intimate cart turns on hide-adult; read cart API and DOM; try to check out | Cart lines return neutral name + server-blurred thumbnail only; no title/description in the payload; checkout blocked until hide-adult is off | M | commerce | I, E | AGE-7, CHK-2 |
| L-25 | Analytics and ad pixels | Load Intimate pages and Kids pages; record every outbound request (Playwright `page.on('request')`); check `Referer` sent to third parties; read the first-party analytics payload | Zero third-party ad/pixel requests on Intimate or Kids pages (ANA-4). Intimate events only to first-party analytics (ANA-3). `Referrer-Policy: same-origin` (or stricter) on intimate; no intimate URL ever in a third-party Referer. CSP `connect-src`/`img-src`/`script-src` allowlist enforces it | H | platform | E | ANA-3, ANA-4 |
| L-26 | Admin console and preview | Request admin routes and preview endpoints without auth; with a support-agent role; check whether the admin bundle is served on a shopper domain; reuse an admin preview SAS in a shopper browser; check SourceMaps | Admin on its own origin, 2FA (ADM-11), role-scoped (ADM-1, ADM-14); preview SAS short-lived and audited; no admin JS or source maps on shopper domains; admin session cookie never valid on shopper hosts | M | admin-pipeline + platform | I, E | ADM-1, ADM-11, ADM-14 |
| L-27 | API contract / over-fetching | Read raw JSON of list endpoints on main and intimate level 0: are adult fields present but hidden by the UI? GraphQL-like `include`/`fields`/`expand` params | Serializer allowlist per context; `include`/`expand` params ignored or validated against the context | H | catalog-gate | I | AGE-1 |
| L-28 | Wishlists and shared links (Phase 2), reviews | Share a wishlist containing intimate items to an ungated viewer; open on main; reviews with photos on intimate designs | Shared views filtered for the viewer's context; intimate reviews text-only (§9) | M (P2) | catalog-gate | I | CAT-9, CAT-10 |
| L-29 | Downloads | Hit the download endpoint for an intimate order without a gated session; reuse a 24-h link after hide-adult or sign-out; read file names and `Content-Disposition` | Gated account required (DIG-10); neutral file names; link limited and logged; hide-adult blocks issuing new links | M | commerce | I | DIG-5, DIG-10 |
| L-30 | Logs, error tracking, support tooling | Grep app logs, Sentry-style events, and BullMQ job payloads for canaries and SAS tokens | No SAS tokens in logs; adult titles not in third-party error tracking; job payloads carry IDs, not titles | M | platform | I | NFR-9 |
| L-31 | Region and location rules (EC-AGE-04/05) | Spoof IP geolocation headers (`CF-IPCountry`, `X-Forwarded-For`), use an unknown location, change shipping address after gating | Only trusted edge headers used (stripped from client input); unknown location treated as the strictest rule; stricter of location and shipping wins; change takes effect on the next request | M | catalog-gate | I | AGE-5, AGE-9 |
| L-32 | Under-18 and AV provider failure (EC-AGE-03, EC-OPS-05) | Retry gate with new DOB; new OAuth identity with same email; AV provider times out or returns malformed result | Flag sticks to the account (and email); AV failure → stays at current level; no fallback to self-declared | M | catalog-gate | U, I | AGE-6 |
| L-33 | Service worker / PWA / offline cache (if used) | Inspect `CacheStorage` after a gated session | No adult responses in any service-worker cache; cleared on sign-out | L | platform | E | AGE-2 |
| L-34 | Staging and dev sites (SEED-6 publishes seeded designs straight away) | Reach staging without auth; check staging `robots`, OG and indexing | Staging behind auth; `noindex`; separate storage; no real Stripe keys (G-27) | M | platform | I | SEED-6 |

---

### A5. Kids / Intimate separation checks

D1 makes most of CAT-7 structural (kids rows live only on main, adult rows only on intimate), so the
tests target the places where the two still meet: shared code, shared tables, shared people.

| ID | Check | Attack | Expected | Req |
|----|-------|--------|----------|-----|
| K-01 | Storefront/rating constraint | Insert or update `rating=kids, storefront=intimate` and `rating=adult_*, storefront=main` via API, admin, seeding pipeline, raw Prisma | DB `CHECK` constraint rejects; pipeline refuses (EC-SS-03) | CAT-7, D1 |
| K-02 | No kids listing next to Intimate | On intimate: browse, search kids terms ("dinosaur", "alphabet"), recommendations, carousels | Zero kids rows on the intimate storefront | CAT-7 |
| K-03 | No Intimate link on Kids pages | Crawl every Kids page on main as a gated user (if accounts are shared) and as level 0 | No link, banner, footer link or nav item to the intimate site or the 18+ entry (AGE-10). STO-1's 18+ entry is on the main home only | AGE-10, STO-1 |
| K-04 | Emails never mix | Kids-order emails, marketing emails, abandoned-cart; user with both kids and intimate history | No email carries both; kids emails carry no intimate reference; ACC-5 adult marketing off by default | CAT-7, ACC-5 |
| K-05 | Recommendations never cross | Main recs for a user who also buys intimate; intimate recs never suggest kids | Recs scoped to storefront; no cross-storefront personalisation signal | CAT-8 |
| K-06 | Ad pixels absent on Kids and Intimate pages | Playwright request log on every Kids route (lists, design, search with kids results, cart with kids items, checkout of a kids order) and every intimate route | Zero ad/pixel requests. "Kids page" needs a definition (G-24); until then QA treats any page showing a kids-rated design as a Kids page | ANA-4 |
| K-07 | Intimate events never reach ad platforms | Server-side conversions APIs (Meta CAPI, Google enhanced conversions) for intimate orders | Not sent. Only main general orders may be forwarded | ANA-3 |
| K-08 | Mixed-cart rules (PRD §8) | Try to add a kids design to an intimate cart and the other way round | Impossible under D1 (EC-SS-06). §8 "mixed carts" rules become unreachable, see G-01 | §8, D1 |
| K-09 | Custom uploads with children (Phase 2) | Upload a family photo with a child; try to set an adult rating or move to intimate | General rating only, main only (EC-CUS-04) | §6, MOD-8 |
| K-10 | Reviewer separation | Reviewer who opted out of Intimate queue requests intimate review items | 403; not in their queue (ADM-14) | ADM-14 |

---

### A6. PAY-3: no adult-rated item ever reaches Stripe

The control we want: **one guard function inside `StripePaymentProvider`** (not in the controller) that
refuses to create, update or confirm any PaymentIntent / Checkout Session unless
`storefront === 'main'` and every line, re-read from the database at that moment, has
`payment_route === 'stripe'` and a non-adult rating. Plus: the intimate deployment has no Stripe
key at all (EC-SS-10), and a DB constraint ties `payment_route` to rating (PAY-2).

| ID | Attack path | How | Expected |
|----|-------------|-----|----------|
| P-01 | Direct API | POST cart-add / checkout on the main API with an adult design ID (UUID, slug) | 404 at cart-add (design not visible on main). Even if inserted straight into the DB, guard refuses at PaymentIntent creation; no Stripe call recorded by the mock |
| P-02 | Mixed cart | Seed a main cart row pointing at an adult design (simulating a bug or a re-rating), plus general items | Checkout refused for the whole cart with a clear message; no Stripe call. No partial charge for the general items without the customer's consent |
| P-03 | Re-rating after add-to-cart (EC-GEN-06) | Add general design, re-rate to adult, pay | Guard re-reads rating at payment time (CHK-8); item unavailable; no Stripe call |
| P-04 | Promo code / $0 total | Apply a 100% promo or credits so the total is $0 with an adult item in the cart | $0 path still runs the guard (no "skip payment provider when free" bypass); adult item still refused |
| P-05 | Reorder (ORD-6, P1) | Reorder from an old main order whose design is now adult or retired | Reorder rebuilds the cart from current catalog state; adult → refused |
| P-06 | Price change / re-confirm (CHK-8) | Change price mid-checkout so the client re-confirms; change PaymentIntent amount via `update` | Guard runs on every create/update/confirm, not only on create |
| P-07 | Webhook replay / forgery | Replay a real `payment_intent.succeeded` for a different cart; forge a webhook with bad signature; send a valid event whose metadata `cartId` now holds an adult item | Signature verified (PAY-1); event ID idempotency; order built from the **intent's own snapshot**, not the current cart; snapshot validated against the guard; mismatch → order on hold and alert, never fulfilled |
| P-08 | Client-supplied line items | Send `price`, `rating`, `payment_route`, `storefront` in the checkout body | Ignored; server rebuilds every line from DB |
| P-09 | Storefront confusion | Call main checkout with `Host`/header spoofed to intimate, or intimate checkout spoofed to main | Storefront from host allowlist only (L-20); intimate context has no Stripe client (EC-SS-10) |
| P-10 | Cart merge at sign-in | Guest cart on intimate merged into an account's main cart | Merge refuses cross-storefront items (EC-SS-06) |
| P-11 | Downloads, add-ons, upgrades | Buy an adult design as a download; add an add-on to an adult kit; upgrade download→kit (EC-DIG-08) | Same guard on every line type, including non-design lines that reference a design |
| P-12 | Admin-initiated charges | Reprint with a charge, manual order, partial refund + re-charge, saved-card charge from admin | Every Stripe call goes through the guarded provider; no direct `stripe.*` use outside it (lint rule: `stripe` import allowed only in that module) |
| P-13 | Saved cards / off-session | Off-session charge for a subscription-like flow or retry | Same guard |
| P-14 | Data constraint | Insert design with `rating=adult_*` and `payment_route=stripe` | DB constraint rejects (PAY-2) |
| P-15 | Feature switch (EC-CHK-07) | Switch adult payments off; try to buy intimate | Unpurchasable; main store unaffected |

Test evidence: the Stripe mock records every call; each P-xx test asserts **zero recorded calls**,
not only an error response. Named `PAY-3 P-xx ...`. These tests block merge (test-strategy §4).

---

### A7. Top 10 highest-risk leak surfaces

Ranked by likelihood × blast radius:

1. **L-10 Cache keying (CDN, Redis, prerender).** One mis-keyed entry serves adult content to every visitor.
2. **L-20 Storefront resolution / Host spoofing.** Shared API and DB: if storefront can be set by the client, main serves intimate rows.
3. **L-21 + L-01 + L-27 Unscoped catalog queries and over-fetching.** Any new endpoint, facet count or `include` param that skips the storefront and rating predicate.
4. **L-09 Re-rating window.** A general→adult re-rating leaves stale copies in caches, sitemaps, search indexes, recs, carts and queued emails.
5. **L-14 Client-side blur / preloaded reveal.** CSS blur ships the full image; level-1 "blurred rest" and cart tap-to-reveal are easy to get wrong.
6. **L-12 + L-13 Signed URL scope, TTL and storage exposure.** Container-wide or long-lived SAS, anonymous container access, CDN in front of adult storage.
7. **L-03/L-04/L-05 Search, autocomplete, did-you-mean.** Dictionaries and trigram indexes built over the whole table.
8. **L-16 OG / head injection / prerender** for adult routes and crawler user agents.
9. **L-22 + L-23 Emails and order history** across storefronts and accounts (neutral naming, abandoned cart, shared identity).
10. **L-25 Analytics, ad pixels and Referer leakage** of intimate URLs and slugs to third parties (also K-06/K-07).

Next: L-17 error bodies, L-26 admin preview, L-02 by-slug lookups, L-34 staging.

