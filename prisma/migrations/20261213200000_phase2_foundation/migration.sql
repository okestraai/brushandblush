-- Phase 2 in MVP (DECISIONS 2026-12-13): custom outlines foundation, group packs, two-address
-- shipping, gifting, reviews, wishlists. Generated with prisma migrate diff, then hand-written CHECKs.
-- No uploads exist before this migration, so dropping UploadStatus 'rejected' is safe.

-- CreateEnum
CREATE TYPE "CartLineType" AS ENUM ('single', 'group_pack', 'group_pack_child');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "ModerationQueue" AS ENUM ('catalog', 'upload', 'review');

-- AlterEnum
BEGIN;
CREATE TYPE "UploadStatus_new" AS ENUM ('received', 'scanning', 'in_review', 'accepted', 'refused', 'frozen', 'deleted');
ALTER TABLE "uploads" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "uploads" ALTER COLUMN "status" TYPE "UploadStatus_new" USING ("status"::text::"UploadStatus_new");
ALTER TYPE "UploadStatus" RENAME TO "UploadStatus_old";
ALTER TYPE "UploadStatus_new" RENAME TO "UploadStatus";
DROP TYPE "UploadStatus_old";
ALTER TABLE "uploads" ALTER COLUMN "status" SET DEFAULT 'received';
COMMIT;

-- DropIndex
DROP INDEX "moderation_cases_status_subject_type_idx";

-- AlterTable
ALTER TABLE "designs" ADD COLUMN     "source_job_id" TEXT,
ALTER COLUMN "collection_id" DROP NOT NULL,
ALTER COLUMN "category_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "uploads" ADD COLUMN     "byte_size" INTEGER NOT NULL,
ADD COLUMN     "content_type" TEXT NOT NULL,
ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "frozen_at" TIMESTAMP(3),
ADD COLUMN     "perceptual_hash" TEXT,
ADD COLUMN     "refusal_reason" TEXT,
ADD COLUMN     "sha256" TEXT NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "destination" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "head_count" INTEGER,
ADD COLUMN     "line_type" "CartLineType" NOT NULL DEFAULT 'single',
ADD COLUMN     "parent_item_id" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "gift_message" TEXT,
ADD COLUMN     "hide_prices_on_slip" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_gift" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "head_count" INTEGER,
ADD COLUMN     "line_type" "CartLineType" NOT NULL DEFAULT 'single',
ADD COLUMN     "parent_item_id" TEXT;

-- AlterTable
ALTER TABLE "shipments" ADD COLUMN     "gift_message" TEXT,
ADD COLUMN     "hide_prices" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_gift" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "moderation_cases" ADD COLUMN     "queue" "ModerationQueue" NOT NULL,
ADD COLUMN     "signals" JSONB;

-- CreateTable
CREATE TABLE "shipment_items" (
    "shipment_id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "shipment_items_pkey" PRIMARY KEY ("shipment_id","order_item_id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "order_item_id" TEXT,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT NOT NULL DEFAULT '',
    "photo_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
    "moderated_by_id" TEXT,
    "moderated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlists" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Wishlist',
    "share_token" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wishlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "wishlist_id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("wishlist_id","design_id")
);

-- CreateIndex
CREATE INDEX "reviews_design_id_status_idx" ON "reviews"("design_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_user_id_design_id_key" ON "reviews"("user_id", "design_id");

-- CreateIndex
CREATE UNIQUE INDEX "wishlists_share_token_key" ON "wishlists"("share_token");

-- CreateIndex
CREATE INDEX "wishlists_user_id_idx" ON "wishlists"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "designs_source_job_id_key" ON "designs"("source_job_id");

-- CreateIndex
CREATE INDEX "uploads_status_delete_after_idx" ON "uploads"("status", "delete_after");

-- CreateIndex
CREATE INDEX "conversion_jobs_upload_id_idx" ON "conversion_jobs"("upload_id");

-- CreateIndex
CREATE INDEX "moderation_cases_queue_status_idx" ON "moderation_cases"("queue", "status");

-- CreateIndex
CREATE INDEX "moderation_cases_subject_type_subject_id_idx" ON "moderation_cases"("subject_type", "subject_id");

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_source_job_id_fkey" FOREIGN KEY ("source_job_id") REFERENCES "conversion_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_parent_item_id_fkey" FOREIGN KEY ("parent_item_id") REFERENCES "cart_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_parent_item_id_fkey" FOREIGN KEY ("parent_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_moderated_by_id_fkey" FOREIGN KEY ("moderated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_wishlist_id_fkey" FOREIGN KEY ("wishlist_id") REFERENCES "wishlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Hand-written integrity rules ────────────────────────────────────────────
-- Catalog designs sit in a collection + category; custom designs (PRD §6) sit in neither.
ALTER TABLE "designs" ADD CONSTRAINT "designs_catalog_has_collection"
  CHECK (("is_custom" AND "collection_id" IS NULL AND "category_id" IS NULL)
      OR (NOT "is_custom" AND "collection_id" IS NOT NULL AND "category_id" IS NOT NULL));
-- Custom outlines are general rating only (PRD §6).
ALTER TABLE "designs" ADD CONSTRAINT "designs_custom_general_only"
  CHECK (NOT "is_custom" OR "rating" = 'general');

-- CFG-7 group packs: a parent carries the head count; children point at a parent; singles have neither.
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_group_pack_shape" CHECK (
  ("line_type" = 'single' AND "parent_item_id" IS NULL AND "head_count" IS NULL) OR
  ("line_type" = 'group_pack' AND "parent_item_id" IS NULL AND "head_count" BETWEEN 2 AND 100) OR
  ("line_type" = 'group_pack_child' AND "parent_item_id" IS NOT NULL AND "head_count" IS NULL));
-- CFG-8: at most two destinations.
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_destination_range" CHECK ("destination" IN (0, 1));

ALTER TABLE "shipment_items" ADD CONSTRAINT "shipment_items_qty_pos" CHECK ("quantity" > 0);
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_byte_size_pos" CHECK ("byte_size" > 0);
