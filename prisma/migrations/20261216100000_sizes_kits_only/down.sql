-- Rollback for 20261216100000_sizes_kits_only: every size sells singly again, 8 x 10 is the default.
UPDATE "supply_items" SET "active" = true WHERE "sku" = 'ADD-FRAME-8X10';
UPDATE "size_options" SET "is_default" = ("code" = '8x10') WHERE EXISTS (SELECT 1 FROM "size_options" WHERE "code" = '8x10');
ALTER TABLE "size_options" DROP COLUMN "kits_only";
