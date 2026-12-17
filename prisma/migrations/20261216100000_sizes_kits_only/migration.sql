-- SIZE-2 (owner decision 2026-12-16): single designs sell at 11 x 14 and 16 x 20 only; kits and art bundles keep
-- 5 x 7 and 8 x 10. The small sizes stay active (kits use them) and are flagged kits-only. 11 x 14 becomes the default.
ALTER TABLE "size_options" ADD COLUMN "kits_only" BOOLEAN NOT NULL DEFAULT false;

UPDATE "size_options" SET "kits_only" = true WHERE "code" IN ('5x7', '8x10');
UPDATE "size_options" SET "is_default" = ("code" = '11x14') WHERE EXISTS (SELECT 1 FROM "size_options" WHERE "code" = '11x14');

-- Frames are a single-design extra; an 8 x 10 single no longer exists.
UPDATE "supply_items" SET "active" = false WHERE "sku" = 'ADD-FRAME-8X10';
