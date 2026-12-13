# Edge-case catalogue (PRD §5, §13, §18)

Owner: qa-safety-reviewer · Created 2026-12-13 · Source: `docs/PRD.pdf` (Dec 13, 2026)

Every edge-case row in the PRD appears here once, with an ID. Each one becomes an automated test,
named `EC-xxx-nn <requirement IDs> <short title>` so a grep links test, row and requirement.

## How rows are tagged

**Phase**, worked out from PRD §3 and requirement priorities:

| Tag | Meaning |
|-----|---------|
| `1` | Phase 1 launch scope (P0 in §3 Phase 1 and the M1–M9 build order). Must pass before launch (M9). |
| `2` | Phase 2 scope (custom photo-to-outline, groups, two-address, gifting, reviews, wishlists; M10–M11). |
| `3` | Phase 3 scope. No rows fall here today. |
| `UNSCHED` | **Unscheduled.** The feature is in no phase and no milestone (EXP-*, GRO-1/2/5/6, AGE-11, or the row has no requirement behind it). No test gets written until the owner schedules it. Listed in `docs/qa/prd-gaps.md` G-20. |
| `1 (partial)` | Core behaviour is Phase 1, but part of the expected behaviour depends on a P1 or Phase 2 feature. The test covers the Phase 1 part and leaves the rest as a `todo` test. |

**Owner** is the lane that makes the test pass: `catalog-gate`, `commerce`, `admin-pipeline` or `platform`.
Phase 2 custom-upload rows go to `admin-pipeline` (it owns moderation and the imaging worker) until a
custom-service lane exists (see prd-gaps G-21).

**Level**: `U` = unit (vitest), `I` = integration (vitest + real Postgres/Redis via docker, API through
supertest), `E` = e2e (Playwright against the composed stack), `M` = manual/runbook check (no
automated test can show the behaviour; QA checks that the runbook exists).

**Sister-site reading (D1).** Since 2026-12-13 the Intimate collection lives on its own storefront.
"Ungated visitor" means two things now: (a) any visitor on the **main** domain, who must never get an
adult row whatever their gate level, and (b) a level-0 visitor on the **intimate** domain. Tests in
`catalog-gate` rows run against both.

---

## A. Browsing and age gate (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-AGE-01 | Ungated visitor opens a direct link to an Intimate design | "Not found" page with no title, image or hint of the content, plus a neutral link to the 18+ entry. **QA addition:** on the main domain the response is byte-identical (status, body, headers apart from request IDs) to the 404 for a slug that never existed; see gate plan L-17 and L-19 | 1 | catalog-gate | I, E | AGE-1, AGE-4, CAT-2 |
| EC-AGE-02 | Gated user shares an Intimate link on social media | Link preview (OG, Twitter card, oEmbed, JSON-LD) shows only the store name and a generic image, whatever the crawler user agent | 1 | catalog-gate | I | AGE-4, NFR-3 |
| EC-AGE-03 | User enters a date of birth under 18 | Gate fails; account flagged under-18; changing the date on that account cannot retry the gate | 1 | catalog-gate | U, I, E | AGE-6, ACC-2 |
| EC-AGE-04 | Gated user's location changes to a blocked region | Intimate content hidden for that session; existing orders unaffected | 1 | catalog-gate | I | AGE-5, ADM-9, AGE-1 |
| EC-AGE-05 | User in a blocked region uses a shipping address in an allowed region | The stricter of browsing location and shipping address applies | 1 | commerce | U, I | AGE-5, AGE-9, ADM-9 |
| EC-AGE-06 | Ungated user searches for an explicit term | General-collection results only; no "did you mean", autocomplete or zero-result hint that reveals adult titles | 1 | catalog-gate | I, E | CAT-2, AGE-3 |
| EC-AGE-07 | Gated user turns on "hide adult content" with Intimate items in the cart | Items stay in the cart, blurred and neutrally named, with a note explaining why | 1 | commerce | I, E | AGE-7, CHK-2, CHK-9 |
| EC-AGE-08 | Browser's cached page holds adult thumbnails after sign-out | Adult pages send `no-store`; signed image links expire within minutes | 1 | catalog-gate | I, E | AGE-2, AGE-1 |

## B. Configuration and cart (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-CFG-01 | Portrait design at a size that would crop it | The size is disabled with the reason shown (not hidden) | 1 | commerce | U, E | CFG-2, CAT-4 |
| EC-CART-01 | A supply set sells out while in a cart | Cart flags the item and offers another set size or "outline only" | 1 | commerce | I | FUL-5, CFG-5 |
| EC-CART-02 | A design is retired while in a cart | Item marked unavailable and cannot be bought; similar designs suggested | 1 (partial) | commerce | I | ADM-5, CAT-8 (P1: "similar designs" part) |
| EC-CART-03 | Price changes between add-to-cart and payment | New price shown and must be accepted before charging | 1 | commerce | I, E | CHK-8, CFG-3 |
| EC-CART-04 | A guest adds an Intimate item | Not possible; the item is only reachable after sign-in and gating | 1 | commerce | I, E | CHK-9, AGE-1 |
| EC-CART-05 | Promo code that excludes a collection is applied to a mixed cart | Discount applies only to eligible items, and the cart says which | 1 | commerce | U | CHK-5, ADM-6 |
| EC-CART-06 | Very large quantity, such as 200 sheets | Quantities above the group-pack limit go to a "contact us for events" form | 1 (partial) | commerce | U, E | CFG-7 (Phase 2). Phase 1 needs a hard quantity cap; the limit has no value yet (G-22) |
| EC-CART-07 | Same cart edited on two devices | Last write wins per item; totals recomputed on the server | 1 | commerce | I | CHK-1 |

## C. Checkout and payment (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-CHK-01 | Payment succeeds but the browser closes before the confirmation page | Webhook creates the order and the confirmation email is sent | 1 | commerce | I | CHK-7, PAY-1, ORD-2 |
| EC-CHK-02 | Customer double-clicks "pay" | One charge and one order, by idempotency key | 1 | commerce | I, E | PAY-1, CHK-7 |
| EC-CHK-03 | Card declined | Cart kept; clear retry message | 1 | commerce | E | CHK-6 |
| EC-CHK-04 | Address fails validation | Suggested correction offered; customer may override once | 1 | commerce | U, I | CHK-3 |
| EC-CHK-05 | PO box or military address with a 16 x 20 canvas | Shipping options that cannot deliver are hidden, with a reason | 1 | commerce | U | CHK-3, FUL-6, FUL-7, FUL-8 |
| EC-CHK-06 | Chargeback arrives on a custom order | Order flagged, evidence collected, account reviewed | 2 | commerce | I | PAY-1, CUS-7 (no requirement for chargeback handling, G-20) |
| EC-CHK-07 | Payment provider suspends adult transactions | Intimate items become unpurchasable through a feature switch; the rest of the store keeps working. Under D1 this is a per-storefront switch | 1 | commerce | I, E | PAY-4, PAY-5, §17 |

## D. Custom uploads (PRD §13), all Phase 2

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-CUS-01 | Photo resolution too low for the chosen size | Smaller sizes offered; if none work, customer asked for a better photo | 2 | admin-pipeline | U, I | CUS-2 |
| EC-CUS-02 | No clear subject, heavy blur or very dark photo | Conversion refused with tips, before any job runs | 2 | admin-pipeline | I | CUS-3, §6 "What custom refuses" |
| EC-CUS-03 | Group photo with many faces | Customer warned faces will be simplified; steered to larger sizes | 2 | admin-pipeline | I | (no requirement ID, G-20) |
| EC-CUS-04 | Photo of a child in an ordinary family setting | Accepted, general rating only; never storefront=intimate | 2 | admin-pipeline | I | §6, MOD-8, CUS-7 |
| EC-CUS-05 | Upload flagged as nude or sexual | Refused with a neutral policy message; no conversion | 2 | admin-pipeline | I | MOD-8, CUS-3 |
| EC-CUS-06 | Upload matches known CSAM | MOD-10 procedure runs (freeze, preserve, report); customer sees only a generic error; nothing shown back to staff | 2 | admin-pipeline | I | MOD-9, MOD-10, MOD-14 |
| EC-CUS-07 | Celebrity, film still, cartoon character or logo | Refused or sent to review, with the reason | 2 (partial) | admin-pipeline | I | MOD-15 (P1) |
| EC-CUS-08 | Automatic result poor after all regenerations | Paid touch-up offered, or exit without charge | 2 (partial) | admin-pipeline | E | CUS-12 (P1) |
| EC-CUS-09 | Conversion times out or model service down | Job retries; after final failure customer emailed when service returns | 2 | admin-pipeline | I | CUS-6 |
| EC-CUS-10 | Customer deletes a photo with an order in production | Print file kept until delivery plus claim window, then deleted | 2 | admin-pipeline | I | CUS-8, ACC-4 (claim window undefined, G-21) |
| EC-CUS-11 | Customer wants a reprint after the outline was deleted | Told a new upload is needed | 2 | admin-pipeline | I | CUS-11 (P1), ORD-4 |
| EC-CUS-12 | Photo of someone who has died, ordered as a memorial | Accepted under the normal rules | 2 | admin-pipeline | I | §6 |
| EC-CUS-13 | Uploader lacks consent from someone shown | MOD-16 takedown applies; design removed; order refunded or stopped | 2 (partial) | admin-pipeline | I | MOD-12, MOD-16 (P1) |

## E. Fulfilment and after the sale (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-FUL-01 | Partner rejects a print file | Order on hold, support alerted, file regenerated once automatically | 1 | commerce | I | FUL-1, FUL-2, ORD-1 |
| EC-FUL-02 | Partner refuses an order for its content | Rerouted to a second partner or refunded; design flagged | 1 (partial) | commerce | I | FUL-4. No second partner is scheduled, so Phase 1 tests the refund + flag path only |
| EC-FUL-03 | Parcel lost or arrives damaged | Customer reports with photos; reprint ships at no charge | 1 | commerce | I, E | ORD-4, ADM-7 |
| EC-FUL-04 | Kit arrives with supplies missing | Missing items ship separately at no charge | 1 | commerce | I | ORD-4 |
| EC-FUL-05 | Discreet order returned to sender | Customer contacted by email with neutral wording | 1 | commerce | I | AGE-8, ORD-2, FUL-9 |
| EC-FUL-06 | Split shipment has one address fail | Good shipment proceeds; the other waits for a corrected address | 2 | commerce | I | CFG-8, FUL-11 (P1) |
| EC-FUL-07 | Cancellation requested after production starts | Refused with an explanation, except where the law gives a right to cancel | 1 | commerce | U, I | ORD-3, ORD-1 |
| EC-FUL-08 | Customer says a child opened an Intimate parcel | Support follows a written script; packaging rules reviewed against the incident | 1 | commerce | M (+ I that the discreet flag reached the partner payload) | AGE-8, FUL-9 |

## F. Accounts and data (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-ACC-01 | Account deletion requested with an open order | Deletion scheduled for after delivery and the claim window; marketing stops at once | 1 | platform | I | ACC-4, ACC-5 |
| EC-ACC-02 | Two partners share one account; one wants privacy | Intimate PIN (AGE-11) covers the section and its order history | UNSCHED | catalog-gate | E | AGE-11 (P1, not in any milestone) |
| EC-ACC-03 | Guest order email is mistyped | Support corrects the email after verifying payment details; audited | 1 | admin-pipeline | I | ACC-3, ADM-7, ADM-10 |
| EC-ACC-04 | Sign-in from a new device to a gated account | Intimate content stays hidden until the PIN or a fresh sign-in check is passed | 1 (partial) | catalog-gate | I, E | AGE-6, AGE-11 (P1: PIN part). "Fresh sign-in check" is undefined (G-12) |
| EC-ACC-05 | Reviewer account is compromised | Two-factor sign-in, audit log and one-step session revocation limit the damage | 1 | platform | I | ADM-11, ADM-10 (session revocation has no ID, G-20) |

## G. Catalog and AI generation (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-GEN-01 | Generated outline has anatomy errors (extra fingers) | Automated flag, then reviewer rejection; never published | 1 | admin-pipeline | U, I | MOD-2, MOD-1 |
| EC-GEN-02 | Outline has gaps so paint regions bleed together | Closed-region check fails the candidate before review | 1 | admin-pipeline | U | MOD-2 |
| EC-GEN-03 | Lines too thin for 5 x 7 or too heavy at 16 x 20 | Line weight scaled per size; sizes that fail are not offered | 1 | admin-pipeline | U, I | MOD-2, CFG-2 |
| EC-GEN-04 | Generated design resembles a famous artwork, character or person | Rejected at review; reported designs pulled within one business day | 1 (partial) | admin-pipeline | I | MOD-4, MOD-7 (P1: reporting part) |
| EC-GEN-05 | Two published designs are near-duplicates | Duplicate detection blocks the second; existing pairs merged by an admin | 1 | admin-pipeline | U, I | §11 step 4, ADM-4 (merge has no ID, G-20) |
| EC-GEN-06 | Design published with the wrong rating | One-step rating change, takes effect at once, purges cached previews. **Highest-risk catalog row**: under D1 a general↔adult change also moves storefront; see gate plan L-09 | 1 | admin-pipeline (cache purge: catalog-gate) | I, E | ADM-4, MOD-3, AGE-1, AGE-2, PAY-2 |
| EC-GEN-07 | Image model's terms change to forbid adult or commercial use | Generation for that collection pauses; published designs reviewed against new terms | 1 | admin-pipeline | U | SEED-2, §14 |
| EC-GEN-08 | A category has too few designs for a pairing or body type | Representation report in admin flags the gap as a new brief | 1 | admin-pipeline | I | CAT-6, SEED-5 (SEED-5 lacks body type, G-20) |

## H. Growth, referral and gifting (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-GRO-01 | Customer refers themselves with a second email | Credits withheld when payment method, device or address match the referrer | UNSCHED | commerce | U, I | GRO-2 (P0 but in no phase or milestone) |
| EC-GRO-02 | Promo code leaks to a coupon site | Per-code usage caps and an admin kill switch | 1 | commerce | I | CHK-5, ADM-6, NFR-6 |
| EC-GRO-03 | Creator's link used to buy Intimate items | Commission paid; creator's report shows only neutral item names | UNSCHED | commerce | I | GRO-6 (P1, unscheduled) |
| EC-GRO-04 | Shared finished-piece photo contains nudity or a child's face | Moderation holds it; nothing public until approved | 2 | admin-pipeline | I | CAT-10, GRO-3/GRO-4 (P1), MOD-8 |
| EC-GRO-05 | Gift recipient refuses the parcel or the address is wrong | Buyer contacted, not recipient; surprise kept where possible | 2 | commerce | I | CHK-10 |
| EC-GRO-06 | Gift buyer sends an Intimate kit to someone who did not ask for it | Buyer must confirm recipient is an adult who expects it; reports lead to account review | 2 | commerce | I, E | CHK-10, AGE-8 (needs adult payment provider, PAY-5) |
| EC-GRO-07 | Hidden-message kit has a typo in the custom line | Message shown for confirmation before payment; reprints for customer typos discounted, not free | UNSCHED | commerce | E | EXP-6 (P1, unscheduled) |
| EC-GRO-08 | Hidden message contains abusive or threatening text | Text filter refuses it with a neutral message | UNSCHED | commerce | U | EXP-6 (P1, unscheduled) |
| EC-GRO-09 | Challenge entry copied from another customer | Entries tied to an order number; reported copies removed | UNSCHED | admin-pipeline | I | GRO-5 (P1, unscheduled) |

## I. Peak periods and operations (PRD §13)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-OPS-01 | Orders arrive after the Valentine's Day cutoff | Checkout states the real delivery date and offers a printable gift note | 1 (partial) | commerce | U, E | FUL-6, §10 seasonal load, FUL-10/ADM-13 (P1). Printable gift note has no ID (G-20) |
| EC-OPS-02 | Fulfilment partner falls behind in a peak week | Delivery estimates lengthen from partner queue data; affected customers emailed | 1 | commerce | I | FUL-6, FUL-3 (mock partner must expose queue depth) |
| EC-OPS-03 | Supply batch recalled for safety | Affected orders found by batch number; customers notified with a replacement | 1 | commerce | I | FUL-5 (no batch field in the data model, G-20) |
| EC-OPS-04 | Traffic spikes from a viral post | Catalog pages cached; checkout protected by a queue page, not errors | 1 | platform | I (load) | NFR-8, NFR-2. Caching must follow gate plan L-10 |
| EC-OPS-05 | Age-verification provider is down | Level 2 content stays locked; customers told to try later; no fallback to self-declaration | 1 | catalog-gate | I | AGE-6, §12 AgeVerifier |
| EC-OPS-06 | Moderation queue exceeds one business day | Alert to owner; custom orders show a longer wait before payment | 2 | admin-pipeline | I | MOD-13 |

## J. Catalog seeding (PRD §18)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-SEED-01 | Image model refuses a prompt | Row logged with the refusal and skipped; run continues | 1 | admin-pipeline | U | SEED-1, SEED-4 |
| EC-SEED-02 | Model returns shaded or coloured art instead of line art | Clean-up rejects it; row retried with a stricter prompt | 1 | admin-pipeline | U | SEED-1, MOD-2 |
| EC-SEED-03 | Category falls short of its target after checks | Coverage report flags it; pipeline reruns only the missing rows | 1 | admin-pipeline | I | SEED-5, SEED-1, SEED-3 |
| EC-SEED-04 | Run exceeds its cost cap | Pipeline stops cleanly, saves progress and reports what remains | 1 | admin-pipeline | U, I | SEED-1, SEED-4 |
| EC-SEED-05 | Same scene appears many times with small changes | Duplicate detection keeps the best candidate per scene and pairing | 1 | admin-pipeline | U | §18 step 5, SEED-5 |
| EC-SEED-06 | Model's terms forbid commercial use or adult content | Model not used for the affected collection; checked before any run | 1 | admin-pipeline | U | SEED-2 |

## K. Digital downloads (PRD §5)

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-DIG-01 | Email link expires before the customer downloads | New link issued from order history or by support | 1 | commerce | I, E | DIG-5, DIG-4 |
| EC-DIG-02 | Download limit reached | Customer told why; support can reset after a check (audited) | 1 | commerce | I | DIG-5, ADM-7, ADM-10 |
| EC-DIG-03 | Customer prints at the wrong scale | Print guide says "actual size, no scaling"; file has a 1-inch check mark | 1 | admin-pipeline | U | DIG-2, DIG-3 |
| EC-DIG-04 | Print shop refuses an explicit design | Print guide warns in advance; suggests home printing or the shipped kit | 1 (partial) | admin-pipeline | U | DIG-3, DIG-10. Intimate downloads cannot be bought until PAY-5 (P1) |
| EC-DIG-05 | File found shared on a public site | Order identifier links it to an account; account warned or closed; takedown sent | 1 | commerce | I | DIG-11, DIG-8 |
| EC-DIG-06 | Guest buys a download and loses the email | Support resends after verifying order email and payment details | 1 | commerce | I | DIG-4, ACC-3, ADM-7 |
| EC-DIG-07 | Customer disputes the charge after downloading | Download log (time, device) kept as evidence | 1 | commerce | I | DIG-5, DIG-9 |
| EC-DIG-08 | Customer wants to upgrade a download to a shipped kit | Download price credited toward the kit within 14 days | UNSCHED | commerce | I | (no requirement ID, G-19) |

---

## L. QA-derived rows: sister-site separation (not in the PRD; added for D1)

D1 puts both storefronts on one codebase, database and Redis, so the separation itself needs tests.
These rows are counted separately from the PRD totals.

| ID | Situation | Expected behaviour | Phase | Owner | Level | Covers |
|----|-----------|--------------------|-------|-------|-------|--------|
| EC-SS-01 | Main-domain request for an intimate design by ID, slug or old URL | Same 404 as a slug that never existed: status, body, headers, size class, timing within noise | 1 | catalog-gate | I | AGE-1, D1 |
| EC-SS-02 | Request to the main host carrying `X-Storefront: intimate`, `?storefront=intimate`, a spoofed `X-Forwarded-Host`, or an intimate cookie | Storefront comes only from the trusted host mapping; the overrides are ignored; main rows only | 1 | platform | I | D1, AGE-1 |
| EC-SS-03 | A write tries to save `rating=kids` with `storefront=intimate`, or `rating=adult_*` with `storefront=main` | Rejected by a DB check constraint and by the service; audited | 1 | platform | U, I | D1, CAT-7, PAY-2 |
| EC-SS-04 | A published main design is re-rated general → adult_* | Leaves main at once: lists, search, sitemaps, prerender, OG, caches, recommendations; carts holding it show it as unavailable; never charged through Stripe; no new adult row appears on main | 1 | admin-pipeline + catalog-gate + commerce | I, E | ADM-4, PAY-3, AGE-1 |
| EC-SS-05 | One person holds accounts on both storefronts with the same email | Main order history, emails, data export and support views on main never show intimate orders (identity model still undecided, G-09) | 1 | platform | I | ACC-2, ACC-4, ORD-2 |
| EC-SS-06 | Guest cart merges into an account cart at sign-in | Merge never crosses storefronts | 1 | commerce | I | CHK-1, D1 |
| EC-SS-07 | Promo code made on one storefront is redeemed on the other | Rejected as "invalid code", same message as an unknown code | 1 | commerce | I | CHK-5, D1 |
| EC-SS-08 | Main home and Kids pages | Home shows one text-only 18+ entry (STO-1). Kids pages, kids emails and kids search show no link or reference to Intimate, even for gated users | 1 | catalog-gate | E | STO-1, AGE-10, CAT-7 |
| EC-SS-09 | Session cookie from one storefront sent to the other's API | Not accepted; cookies are host-only, `Secure`, `HttpOnly`, `SameSite=Lax` or stricter | 1 | platform | I | D1, §12 Auth |
| EC-SS-10 | Intimate storefront boot and checkout | No Stripe key is loaded for storefront=intimate; building a Stripe client in that context throws | 1 | commerce | U, I | PAY-3, PAY-4 |

---

## Counts

PRD rows: 72 from §13, 6 from §18 and 8 from §5, so **86** in total. QA-derived sister-site rows: 10 (not included below).

### By phase

| Phase | Rows | Partial rows |
|-------|------|--------------|
| 1 | 60 | 7: CART-02, CART-06, FUL-02, ACC-04, GEN-04, OPS-01, DIG-04 |
| 2 | 19 | 3: CUS-07, CUS-08, CUS-13 |
| 3 | 0 | |
| UNSCHED | 7 | ACC-02, GRO-01, GRO-03, GRO-07, GRO-08, GRO-09, DIG-08 |

### By owner

| Owner | Phase 1 | Phase 2 | UNSCHED | Total |
|-------|---------|---------|---------|-------|
| catalog-gate | 8 | 0 | 1 | 9 |
| commerce | 32 | 4 | 5 | 41 |
| admin-pipeline | 17 | 15 | 1 | 33 |
| platform | 3 | 0 | 0 | 3 |
| **Total** | **60** | **19** | **7** | **86** |

- catalog-gate, Phase 1: AGE-01/02/03/04/06/08, ACC-04, OPS-05.
- commerce, Phase 1: AGE-05/07, CFG-01, CART-01..07, CHK-01..05/07, FUL-01..05/07/08, GRO-02, OPS-01..03, DIG-01/02/05/06/07. Phase 2: CHK-06, FUL-06, GRO-05/06.
- admin-pipeline, Phase 1: ACC-03, GEN-01..08, SEED-01..06, DIG-03/04. Phase 2: CUS-01..13, GRO-04, OPS-06.
- platform, Phase 1: ACC-01, ACC-05, OPS-04.

QA-derived rows EC-SS-01..10 are all Phase 1: catalog-gate 2, platform 4, commerce 3, shared 1 (SS-04).
