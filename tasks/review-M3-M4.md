# Review: M3 configurator + pricing, M4 cart / checkout / payments / downloads (commerce lane) — started

Reviewer: qa-safety-reviewer · Started 2026-12-13 against the uncommitted working tree. The lane has landed the
pure pricing engine (`apps/api/src/pricing/pricing-engine.ts`), contracts (`packages/contracts/src/commerce.ts`),
pricing settings, and migrations `20261213220000_commerce_checkout` and `20261213240000_commerce_copies`. No cart,
checkout, webhook, order or download endpoints exist yet, so this file holds early findings and the test plan
that applies as they land. No failing tests yet (nothing executable to attack beyond the pure engine).

## Findings so far

### M34-F01 (S2) Group packs: one medium for every design, no CFG-6 check in the engine; kids + couples mixing
`priceGroupPack` prices all designs at one `mediumId` and never refuses acrylic when a kids design is in the pack
(it does pick the kids-safe supply set). The quote path (`blocksFor`) has the CFG-6 rule, the group-pack path doesn't.
Also undecided: may a group pack mix kids and couples designs? The Groups view is couples-only (CAT-7).
Expected: group-pack quote and cart-add refuse a non-kids-safe medium when any design is kids (CFG-6), and the
owner decides whether packs are single-audience (QA default: yes, matching the Groups view). Test to add with the
group-pack endpoint (EC-MVP-05).

### M34-F02 (S3) Migration hygiene
`20261213240000_commerce_copies` renames a column and deletes `compatibility_rules` rows created by the lane's own
previous, still-uncommitted migration. The brief asks for additive migrations; since neither is committed, fold the
rename into `20261213220000_commerce_checkout` before the lead commits, and keep the data delete in the seed instead
of a migration (it removes seed rows by shape, which would also delete owner-entered rules later).

### M34-F03 (S3) Promo redemption cap keyed on raw email
`promo_redemptions` is unique on `(promo_code_id, email)`. Unless emails are normalised (lower-case, trimmed) before
insert, `Ana@x.com` and `ana@x.com` redeem a single-use code twice (EC-GRO-02). Test with the promo endpoint.

### M34-F04 (S4) Group-tier settings can be set out of order
`GROUP_TIER{1,2,3}_COPIES` are validated independently; tier 3 below tier 2 makes `groupTierPct` pick a smaller
discount for bigger packs. Validate ordering in the admin settings write (admin-pipeline) or in the engine.

### M34-F05 (S4) Duplicate add-on IDs are charged twice
`linePrice` sums `sel.addOnIds` without de-duplicating. De-dup in `normalizeSelection`.

## Test plan as endpoints land (owner: commerce; QA adds failing tests here first)

| ID | Check | Source |
|----|-------|--------|
| P-R3 | `StripePaymentProvider` keeps `assertNoAdultLines` + integer/positive cents checks (M1-F12) | gate plan §5 |
| P-R4 | Checkout rebuilds every line from DB; client `price`, `rating`, `unitPriceCents` ignored | gate plan §5 |
| P-R5 | Webhook: signature, `webhook_events (source, event_id)` idempotency, order built from `checkout_sessions.snapshot`, amount compared with the snapshot total | EC-CHK-01/02 |
| P-R6 | 100 % promo / $0 total still runs the guard and creates exactly one order | EC-CART-05 |
| P-R7 | No `stripe` import outside the provider module | lint |
| C-06 | Customer B cannot add customer A's custom design to a cart; custom lines only for the owner | EC-MVP-02 |
| U-07 | Cart-add 404 for hidden designs; `retired` line status at checkout (EC-CART-02) | gate plan §4.1 |
| CHK-8 | Price change between add and pay → `price_changed`, must accept (EC-CART-03) | edge cases |
| DIG-5 | Download links: entitlement check, per-item limit, 24 h TTL from settings, `download_events` row, guest access by `access_token_hash` only, constant-time compare | EC-DIG-01/02/07 |
| ORD-1 | Every illegal pair in `ORDER_TRANSITIONS` rejected by the order service | G-28 |
| CFG-8 | Two destinations max; each shipment its own address; gift message per shipment, text-checked (CHK-10) | EC-FUL-06 |
| CFG-6 | Acrylic refused for kids lines and kids group packs (M34-F01) | EC-MVP-05 |
| EC-CART-06 | More than `MAX_COPIES` (30) → events form, not a cart line | G-22 |
| Money | Totals recomputed on the server; promo allocation in cents, largest remainder (G-31) | — |
