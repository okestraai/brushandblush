ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_extra_supply_sets_check";
ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "extra_supply_sets";
ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "add_on_qty";
ALTER TABLE "supply_items" DROP CONSTRAINT IF EXISTS "supply_items_fits_size_id_fkey";
ALTER TABLE "supply_items" DROP COLUMN IF EXISTS "fits_size_id";
