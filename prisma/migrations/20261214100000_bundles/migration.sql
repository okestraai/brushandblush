-- BUN-1..8 (2026-12-14): curated kits (couples and group) and bundle cart / order lines.
ALTER TYPE "CartLineType" ADD VALUE 'bundle';
ALTER TYPE "CartLineType" ADD VALUE 'bundle_child';

CREATE TYPE "BundleKind" AS ENUM ('couples', 'group');
CREATE TYPE "BundleStatus" AS ENUM ('draft', 'published', 'hidden');

CREATE TABLE "bundles" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "kind" "BundleKind" NOT NULL,
    "pairing" "Pairing",
    "status" "BundleStatus" NOT NULL DEFAULT 'draft',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "discount_pct" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "bundles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bundles_discount_pct_range" CHECK ("discount_pct" IS NULL OR ("discount_pct" >= 0 AND "discount_pct" <= 50))
);
CREATE UNIQUE INDEX "bundles_storefront_slug_key" ON "bundles"("storefront", "slug");

CREATE TABLE "bundle_designs" (
    "bundle_id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "bundle_designs_pkey" PRIMARY KEY ("bundle_id", "design_id")
);
CREATE INDEX "bundle_designs_design_id_idx" ON "bundle_designs"("design_id");
ALTER TABLE "bundle_designs" ADD CONSTRAINT "bundle_designs_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "bundles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bundle_designs" ADD CONSTRAINT "bundle_designs_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items" ADD COLUMN "bundle_id" TEXT;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "bundles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD COLUMN "bundle_id" TEXT;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "bundles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- BUN-8 / CAT-7: a kit holds couples-audience designs only, enforced in the database as well as the API.
CREATE FUNCTION bundle_designs_couples_only() RETURNS trigger AS $$
BEGIN
  IF (SELECT audience FROM designs WHERE id = NEW.design_id) <> 'couples' OR (SELECT is_custom FROM designs WHERE id = NEW.design_id) THEN
    RAISE EXCEPTION 'bundle_designs: only catalog couples designs can be in a kit (BUN-8)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER bundle_designs_couples_only BEFORE INSERT OR UPDATE ON "bundle_designs" FOR EACH ROW EXECUTE FUNCTION bundle_designs_couples_only();
