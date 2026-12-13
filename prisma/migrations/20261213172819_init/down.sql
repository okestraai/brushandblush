-- Reverse of migration.sql (generated: prisma migrate diff --from-schema-datamodel --to-empty).
-- Drops every table and enum created by the init migration.
-- DropForeignKey
ALTER TABLE "public"."refresh_tokens" DROP CONSTRAINT "refresh_tokens_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."addresses" DROP CONSTRAINT "addresses_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."categories" DROP CONSTRAINT "categories_collection_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."designs" DROP CONSTRAINT "designs_collection_id_audience_fkey";

-- DropForeignKey
ALTER TABLE "public"."designs" DROP CONSTRAINT "designs_category_id_collection_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."designs" DROP CONSTRAINT "designs_owner_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_assets" DROP CONSTRAINT "design_assets_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_assets" DROP CONSTRAINT "design_assets_size_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_sizes" DROP CONSTRAINT "design_sizes_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_sizes" DROP CONSTRAINT "design_sizes_size_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_mediums" DROP CONSTRAINT "design_mediums_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."design_mediums" DROP CONSTRAINT "design_mediums_medium_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."merch_view_designs" DROP CONSTRAINT "merch_view_designs_view_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."merch_view_designs" DROP CONSTRAINT "merch_view_designs_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."supply_items" DROP CONSTRAINT "supply_items_medium_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."compatibility_rules" DROP CONSTRAINT "compatibility_rules_size_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."compatibility_rules" DROP CONSTRAINT "compatibility_rules_medium_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."uploads" DROP CONSTRAINT "uploads_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."conversion_jobs" DROP CONSTRAINT "conversion_jobs_upload_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."carts" DROP CONSTRAINT "carts_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."cart_items" DROP CONSTRAINT "cart_items_cart_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."cart_items" DROP CONSTRAINT "cart_items_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."cart_items" DROP CONSTRAINT "cart_items_size_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."cart_items" DROP CONSTRAINT "cart_items_medium_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."orders" DROP CONSTRAINT "orders_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."orders" DROP CONSTRAINT "orders_promo_code_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."order_items" DROP CONSTRAINT "order_items_order_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."order_items" DROP CONSTRAINT "order_items_design_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."payments" DROP CONSTRAINT "payments_order_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."order_status_events" DROP CONSTRAINT "order_status_events_order_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."shipments" DROP CONSTRAINT "shipments_order_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."shipments" DROP CONSTRAINT "shipments_address_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."moderation_cases" DROP CONSTRAINT "moderation_cases_assigned_to_fkey";

-- DropForeignKey
ALTER TABLE "public"."audit_logs" DROP CONSTRAINT "audit_logs_actor_id_fkey";

-- DropTable
DROP TABLE "public"."users";

-- DropTable
DROP TABLE "public"."refresh_tokens";

-- DropTable
DROP TABLE "public"."magic_link_tokens";

-- DropTable
DROP TABLE "public"."addresses";

-- DropTable
DROP TABLE "public"."collections";

-- DropTable
DROP TABLE "public"."categories";

-- DropTable
DROP TABLE "public"."designs";

-- DropTable
DROP TABLE "public"."design_assets";

-- DropTable
DROP TABLE "public"."design_sizes";

-- DropTable
DROP TABLE "public"."design_mediums";

-- DropTable
DROP TABLE "public"."merch_views";

-- DropTable
DROP TABLE "public"."merch_view_designs";

-- DropTable
DROP TABLE "public"."size_options";

-- DropTable
DROP TABLE "public"."mediums";

-- DropTable
DROP TABLE "public"."supply_items";

-- DropTable
DROP TABLE "public"."compatibility_rules";

-- DropTable
DROP TABLE "public"."uploads";

-- DropTable
DROP TABLE "public"."conversion_jobs";

-- DropTable
DROP TABLE "public"."carts";

-- DropTable
DROP TABLE "public"."cart_items";

-- DropTable
DROP TABLE "public"."orders";

-- DropTable
DROP TABLE "public"."order_items";

-- DropTable
DROP TABLE "public"."payments";

-- DropTable
DROP TABLE "public"."order_status_events";

-- DropTable
DROP TABLE "public"."shipments";

-- DropTable
DROP TABLE "public"."promo_codes";

-- DropTable
DROP TABLE "public"."moderation_cases";

-- DropTable
DROP TABLE "public"."app_settings";

-- DropTable
DROP TABLE "public"."audit_logs";

-- DropEnum
DROP TYPE "public"."Storefront";

-- DropEnum
DROP TYPE "public"."UserRole";

-- DropEnum
DROP TYPE "public"."CollectionAudience";

-- DropEnum
DROP TYPE "public"."DesignRating";

-- DropEnum
DROP TYPE "public"."DetailLevel";

-- DropEnum
DROP TYPE "public"."AgeBand";

-- DropEnum
DROP TYPE "public"."Orientation";

-- DropEnum
DROP TYPE "public"."Pairing";

-- DropEnum
DROP TYPE "public"."DesignStatus";

-- DropEnum
DROP TYPE "public"."AssetKind";

-- DropEnum
DROP TYPE "public"."InkProfile";

-- DropEnum
DROP TYPE "public"."SupplyKind";

-- DropEnum
DROP TYPE "public"."KitType";

-- DropEnum
DROP TYPE "public"."KitFormat";

-- DropEnum
DROP TYPE "public"."OrderStatus";

-- DropEnum
DROP TYPE "public"."PaymentStatus";

-- DropEnum
DROP TYPE "public"."ShipmentStatus";

-- DropEnum
DROP TYPE "public"."PromoType";

-- DropEnum
DROP TYPE "public"."UploadStatus";

-- DropEnum
DROP TYPE "public"."JobStatus";

-- DropEnum
DROP TYPE "public"."ModerationSubject";

-- DropEnum
DROP TYPE "public"."ModerationStatus";

-- DropEnum
DROP TYPE "public"."ModerationDecision";

