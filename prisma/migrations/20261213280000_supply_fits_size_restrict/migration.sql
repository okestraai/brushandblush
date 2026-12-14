-- commerce (2026-12-13, QA S4): a size that a frame fits can't be deleted out from under it (Restrict, not SetNull:
-- a frame with no size would be offered at every size); index the FK for the offer lookup.
ALTER TABLE "supply_items" DROP CONSTRAINT "supply_items_fits_size_id_fkey";
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_fits_size_id_fkey" FOREIGN KEY ("fits_size_id") REFERENCES "size_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "supply_items_fits_size_id_idx" ON "supply_items"("fits_size_id");
