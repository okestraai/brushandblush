-- commerce (2026-12-13): supplies & extras in the order builder. Additive only.
-- Frames fit one print size; offered only at that size.
ALTER TABLE "supply_items" ADD COLUMN "fits_size_id" TEXT;
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_fits_size_id_fkey" FOREIGN KEY ("fits_size_id") REFERENCES "size_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Back-fill the seeded frames from their SKU convention (ADD-FRAME-<SIZE CODE>), e.g. ADD-FRAME-8X10 -> 8x10.
UPDATE "supply_items" s SET "fits_size_id" = z."id"
  FROM "size_options" z
  WHERE s."kind" = 'add_on' AND s."sku" = 'ADD-FRAME-' || UPPER(z."code") AND s."fits_size_id" IS NULL;

-- Extras with quantities on cart lines, and extra supply sets on Full kits.
ALTER TABLE "cart_items" ADD COLUMN "add_on_qty" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "cart_items" ADD COLUMN "extra_supply_sets" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_extra_supply_sets_check" CHECK ("extra_supply_sets" >= 0 AND "extra_supply_sets" <= 10);
