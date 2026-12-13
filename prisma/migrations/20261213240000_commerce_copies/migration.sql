-- commerce-engineer: DECISIONS 2026-12-13 "Copies replace the Duet/Shared formats". Additive only:
-- * `additional_copy_cents` (per-size price of each copy after the first) is added and back-filled from the
--   Duet-era `second_copy_cents`, which stays as an unused legacy column (drop it in a later cleanup migration).
-- * `format` on cart and order lines becomes nullable (new lines leave it null; `quantity` is the number of copies).
-- Format-based compatibility rules are no longer seeded and never match in the pricing engine; no rows are deleted.
ALTER TABLE "size_options" ADD COLUMN "additional_copy_cents" INTEGER NOT NULL DEFAULT 0;
UPDATE "size_options" SET "additional_copy_cents" = "second_copy_cents";
ALTER TABLE "size_options" ADD CONSTRAINT "size_options_additional_copy_cents_nonneg" CHECK ("additional_copy_cents" >= 0);
ALTER TABLE "cart_items" ALTER COLUMN "format" DROP NOT NULL;
ALTER TABLE "order_items" ALTER COLUMN "format" DROP NOT NULL;
