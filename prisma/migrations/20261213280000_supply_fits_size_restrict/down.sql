DROP INDEX IF EXISTS "supply_items_fits_size_id_idx";
ALTER TABLE "supply_items" DROP CONSTRAINT IF EXISTS "supply_items_fits_size_id_fkey";
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_fits_size_id_fkey" FOREIGN KEY ("fits_size_id") REFERENCES "size_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;
