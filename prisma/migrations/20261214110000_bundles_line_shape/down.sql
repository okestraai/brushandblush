-- Back to the group-pack-only shape rule (kit lines are removed or flattened by the bundles down migration).
DELETE FROM "cart_items" WHERE "line_type"::text IN ('bundle', 'bundle_child');
UPDATE "order_items" SET "line_type" = 'single', "parent_item_id" = NULL WHERE "line_type"::text IN ('bundle', 'bundle_child');
ALTER TABLE "cart_items" DROP CONSTRAINT "cart_items_group_pack_shape";
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_group_pack_shape";
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
