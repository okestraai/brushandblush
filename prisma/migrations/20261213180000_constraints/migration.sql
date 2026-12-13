-- Hand-written integrity rules Prisma's schema language cannot express.
-- Reverse with ./down.sql (see prisma/scripts/down.ts).

-- DECISIONS 2026-12-13: Intimate is out of the MVP. No adult rating may be stored.
-- Dropping these two constraints is the first step if Intimate returns.
ALTER TABLE "designs" ADD CONSTRAINT "designs_no_adult_rating_mvp"
  CHECK ("rating" NOT IN ('adult_sensual', 'adult_nude', 'adult_explicit'));
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_no_adult_rating_mvp"
  CHECK ("rating" NOT IN ('adult_sensual', 'adult_nude', 'adult_explicit'));

-- Kids separation: a design is rated kids iff it sits in a kids collection. `audience` is pinned to the
-- collection's audience by the composite FK designs(collection_id, audience) -> collections(id, audience).
ALTER TABLE "designs" ADD CONSTRAINT "designs_kids_audience_rating"
  CHECK (("rating" = 'kids') = ("audience" = 'kids'));
-- Kids designs carry an age band (PRD §4); other designs don't.
ALTER TABLE "designs" ADD CONSTRAINT "designs_kids_have_age_band"
  CHECK (("rating" = 'kids') = ("age_band" IS NOT NULL));
-- PRD §12: custom designs have an owner; catalog designs don't.
ALTER TABLE "designs" ADD CONSTRAINT "designs_custom_has_owner"
  CHECK ("is_custom" = ("owner_user_id" IS NOT NULL));

-- Money is integer cents and never negative.
ALTER TABLE "size_options" ADD CONSTRAINT "size_options_cents_nonneg" CHECK ("base_price_cents" >= 0 AND "download_price_cents" >= 0);
ALTER TABLE "mediums" ADD CONSTRAINT "mediums_cents_nonneg" CHECK ("surcharge_cents" >= 0);
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_cents_nonneg" CHECK ("price_cents" >= 0 AND "stock" >= 0);
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cents_nonneg" CHECK ("unit_price_cents" >= 0 AND "quantity" > 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_cents_nonneg"
  CHECK ("subtotal_cents" >= 0 AND "discount_cents" >= 0 AND "shipping_cents" >= 0 AND "tax_cents" >= 0 AND "total_cents" >= 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_cents_nonneg"
  CHECK ("unit_price_cents" >= 0 AND "line_total_cents" >= 0 AND "quantity" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_cents_nonneg"
  CHECK ("amount_cents" >= 0 AND "refunded_cents" >= 0 AND "refunded_cents" <= "amount_cents");
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_value_valid"
  CHECK ("value" >= 0 AND "minimum_cents" >= 0 AND ("type" <> 'percent' OR "value" BETWEEN 1 AND 100));

-- ADM-10: the audit log is append-only.
CREATE FUNCTION "audit_logs_reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;
CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "audit_logs_reject_change"();
