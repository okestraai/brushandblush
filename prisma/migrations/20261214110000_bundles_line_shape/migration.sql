-- BUN-1 (2026-12-14): kit lines join the parent/child shape rule. A kit parent has no parent and no head count; its
-- designs are children. Compared as text so the enum values added in the previous migration are safe to reference.
ALTER TABLE "cart_items" DROP CONSTRAINT "cart_items_group_pack_shape";
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_group_pack_shape" CHECK (
  ("line_type"::text = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type"::text = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'bundle' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'bundle_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_group_pack_shape";
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_group_pack_shape" CHECK (
  ("line_type"::text = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type"::text = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'bundle' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type"::text = 'bundle_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
