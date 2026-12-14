-- Roll back BUN-1..8 bundles. Kit lines in carts are removed (children cascade from their parent); order lines keep
-- their snapshot and become plain lines: a kit's parent becomes a single line holding the shared supply set price
-- (titled with its first design), so order totals still add up. Meant for rollback before launch.
-- Postgres cannot drop enum values, so CartLineType is rebuilt; the shape CHECKs compare it, so they are dropped first.
DELETE FROM "cart_items" WHERE "line_type" IN ('bundle', 'bundle_child');
UPDATE "order_items" SET "line_type" = 'single', "parent_item_id" = NULL WHERE "line_type"::text IN ('bundle', 'bundle_child');

ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "order_items_bundle_id_fkey";
ALTER TABLE "order_items" DROP COLUMN IF EXISTS "bundle_id";
ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_bundle_id_fkey";
ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "bundle_id";

DROP TRIGGER IF EXISTS bundle_designs_couples_only ON "bundle_designs";
DROP FUNCTION IF EXISTS bundle_designs_couples_only();
DROP TABLE IF EXISTS "bundle_designs";
DROP TABLE IF EXISTS "bundles";
DROP TYPE IF EXISTS "BundleStatus";
DROP TYPE IF EXISTS "BundleKind";

ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_group_pack_shape";
ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "order_items_group_pack_shape";
ALTER TYPE "CartLineType" RENAME TO "CartLineType_old";
CREATE TYPE "CartLineType" AS ENUM ('single', 'group_pack', 'group_pack_child');
ALTER TABLE "cart_items" ALTER COLUMN "line_type" DROP DEFAULT;
ALTER TABLE "cart_items" ALTER COLUMN "line_type" TYPE "CartLineType" USING ("line_type"::text::"CartLineType");
ALTER TABLE "cart_items" ALTER COLUMN "line_type" SET DEFAULT 'single';
ALTER TABLE "order_items" ALTER COLUMN "line_type" DROP DEFAULT;
ALTER TABLE "order_items" ALTER COLUMN "line_type" TYPE "CartLineType" USING ("line_type"::text::"CartLineType");
ALTER TABLE "order_items" ALTER COLUMN "line_type" SET DEFAULT 'single';
DROP TYPE "CartLineType_old";
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
