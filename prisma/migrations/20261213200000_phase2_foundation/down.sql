-- Reverse of 20261213200000_phase2_foundation. Hand-written CHECKs on dropped tables go with them.
-- Data-safe: refuses while any upload is frozen (legal hold, MOD-10); maps in_review -> scanning and
-- refused -> rejected. Reviews, wishlists, shipment items and custom designs are dropped.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "uploads" WHERE "status" = 'frozen') THEN
    RAISE EXCEPTION 'Refusing to roll back: frozen uploads are legal holds (MOD-10). Resolve them first.';
  END IF;
END $$;
ALTER TABLE "designs" DROP CONSTRAINT IF EXISTS "designs_catalog_has_collection";
ALTER TABLE "designs" DROP CONSTRAINT IF EXISTS "designs_custom_general_only";
ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_group_pack_shape";
ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_destination_range";
ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "order_items_group_pack_shape";
-- Custom designs cannot exist in the old shape (collection required).
DELETE FROM "designs" WHERE "collection_id" IS NULL OR "category_id" IS NULL;
-- AlterEnum
BEGIN;
CREATE TYPE "UploadStatus_new" AS ENUM ('received', 'scanning', 'rejected', 'accepted', 'deleted');
ALTER TABLE "uploads" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "uploads" ALTER COLUMN "status" TYPE "UploadStatus_new" USING ((CASE "status"::text WHEN 'in_review' THEN 'scanning' WHEN 'refused' THEN 'rejected' ELSE "status"::text END)::"UploadStatus_new");
ALTER TYPE "UploadStatus" RENAME TO "UploadStatus_old";
ALTER TYPE "UploadStatus_new" RENAME TO "UploadStatus";
DROP TYPE "UploadStatus_old";
ALTER TABLE "uploads" ALTER COLUMN "status" SET DEFAULT 'received';
COMMIT;

-- DropForeignKey
ALTER TABLE "designs" DROP CONSTRAINT "designs_source_job_id_fkey";

-- DropForeignKey
ALTER TABLE "cart_items" DROP CONSTRAINT "cart_items_parent_item_id_fkey";

-- DropForeignKey
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_parent_item_id_fkey";

-- DropForeignKey
ALTER TABLE "shipment_items" DROP CONSTRAINT "shipment_items_shipment_id_fkey";

-- DropForeignKey
ALTER TABLE "shipment_items" DROP CONSTRAINT "shipment_items_order_item_id_fkey";

-- DropForeignKey
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_design_id_fkey";

-- DropForeignKey
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_user_id_fkey";

-- DropForeignKey
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_order_item_id_fkey";

-- DropForeignKey
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_moderated_by_id_fkey";

-- DropForeignKey
ALTER TABLE "wishlists" DROP CONSTRAINT "wishlists_user_id_fkey";

-- DropForeignKey
ALTER TABLE "wishlist_items" DROP CONSTRAINT "wishlist_items_wishlist_id_fkey";

-- DropForeignKey
ALTER TABLE "wishlist_items" DROP CONSTRAINT "wishlist_items_design_id_fkey";

-- DropIndex
DROP INDEX "designs_source_job_id_key";

-- DropIndex
DROP INDEX "uploads_status_delete_after_idx";

-- DropIndex
DROP INDEX "conversion_jobs_upload_id_idx";

-- DropIndex
DROP INDEX "moderation_cases_queue_status_idx";

-- DropIndex
DROP INDEX "moderation_cases_subject_type_subject_id_idx";

-- AlterTable
ALTER TABLE "designs" DROP COLUMN "source_job_id",
ALTER COLUMN "collection_id" SET NOT NULL,
ALTER COLUMN "category_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "uploads" DROP COLUMN "byte_size",
DROP COLUMN "content_type",
DROP COLUMN "deleted_at",
DROP COLUMN "frozen_at",
DROP COLUMN "perceptual_hash",
DROP COLUMN "refusal_reason",
DROP COLUMN "sha256",
DROP COLUMN "updated_at";

-- AlterTable
ALTER TABLE "cart_items" DROP COLUMN "destination",
DROP COLUMN "head_count",
DROP COLUMN "line_type",
DROP COLUMN "parent_item_id";

-- AlterTable
ALTER TABLE "orders" DROP COLUMN "gift_message",
DROP COLUMN "hide_prices_on_slip",
DROP COLUMN "is_gift";

-- AlterTable
ALTER TABLE "order_items" DROP COLUMN "head_count",
DROP COLUMN "line_type",
DROP COLUMN "parent_item_id";

-- AlterTable
ALTER TABLE "shipments" DROP COLUMN "gift_message",
DROP COLUMN "hide_prices",
DROP COLUMN "is_gift";

-- AlterTable
ALTER TABLE "moderation_cases" DROP COLUMN "queue",
DROP COLUMN "signals";

-- DropTable
DROP TABLE "shipment_items";

-- DropTable
DROP TABLE "reviews";

-- DropTable
DROP TABLE "wishlists";

-- DropTable
DROP TABLE "wishlist_items";

-- DropEnum
DROP TYPE "CartLineType";

-- DropEnum
DROP TYPE "ReviewStatus";

-- DropEnum
DROP TYPE "ModerationQueue";

-- CreateIndex
CREATE INDEX "moderation_cases_status_subject_type_idx" ON "moderation_cases"("status", "subject_type");

