-- CreateEnum
CREATE TYPE "Storefront" AS ENUM ('main');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('customer', 'owner', 'content_manager', 'reviewer', 'moderator', 'support');

-- CreateEnum
CREATE TYPE "CollectionAudience" AS ENUM ('couples', 'kids');

-- CreateEnum
CREATE TYPE "DesignRating" AS ENUM ('general', 'kids', 'adult_sensual', 'adult_nude', 'adult_explicit');

-- CreateEnum
CREATE TYPE "DetailLevel" AS ENUM ('simple', 'medium', 'intricate');

-- CreateEnum
CREATE TYPE "AgeBand" AS ENUM ('age_3_5', 'age_6_8', 'age_9_12');

-- CreateEnum
CREATE TYPE "Orientation" AS ENUM ('portrait', 'landscape', 'square');

-- CreateEnum
CREATE TYPE "Pairing" AS ENUM ('woman_man', 'two_women', 'two_men', 'not_applicable');

-- CreateEnum
CREATE TYPE "DesignStatus" AS ENUM ('draft', 'in_review', 'approved', 'published', 'retired');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('master', 'preview', 'coloured_example', 'colour_guide', 'print_file');

-- CreateEnum
CREATE TYPE "InkProfile" AS ENUM ('light_grey', 'standard', 'waterproof');

-- CreateEnum
CREATE TYPE "SupplyKind" AS ENUM ('supply_set', 'add_on');

-- CreateEnum
CREATE TYPE "KitType" AS ENUM ('outline_only', 'full_kit', 'download');

-- CreateEnum
CREATE TYPE "KitFormat" AS ENUM ('solo', 'duet', 'shared', 'split');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('paid', 'in_production', 'shipped', 'delivered', 'cancelled', 'refunded', 'on_hold');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'succeeded', 'failed', 'refunded', 'partially_refunded');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('pending', 'submitted', 'in_production', 'shipped', 'delivered', 'problem', 'cancelled');

-- CreateEnum
CREATE TYPE "PromoType" AS ENUM ('percent', 'fixed_amount', 'free_shipping');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('received', 'scanning', 'rejected', 'accepted', 'deleted');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('queued', 'running', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "ModerationSubject" AS ENUM ('design', 'upload', 'review');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('open', 'in_review', 'decided');

-- CreateEnum
CREATE TYPE "ModerationDecision" AS ENUM ('approve', 'reject', 'send_back', 'escalate');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "password_hash" TEXT,
    "email_verified_at" TIMESTAMP(3),
    "role" "UserRole" NOT NULL DEFAULT 'customer',
    "marketing_general" BOOLEAN NOT NULL DEFAULT false,
    "marketing_kids" BOOLEAN NOT NULL DEFAULT false,
    "google_sub" TEXT,
    "apple_sub" TEXT,
    "totp_secret_enc" TEXT,
    "totp_enabled_at" TIMESTAMP(3),
    "disabled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" TEXT NOT NULL,
    "mfa_verified" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "user_agent" TEXT,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "magic_link_tokens" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "redirect_to" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "magic_link_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addresses" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "postal_code" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'US',
    "phone" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collections" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "audience" "CollectionAudience" NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "collection_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "designs" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "collection_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "audience" "CollectionAudience" NOT NULL,
    "rating" "DesignRating" NOT NULL,
    "detail_level" "DetailLevel" NOT NULL,
    "age_band" "AgeBand",
    "orientation" "Orientation" NOT NULL,
    "pairing" "Pairing" NOT NULL DEFAULT 'not_applicable',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "representation" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "colour_guide" JSONB,
    "status" "DesignStatus" NOT NULL DEFAULT 'draft',
    "is_custom" BOOLEAN NOT NULL DEFAULT false,
    "owner_user_id" TEXT,
    "popularity" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMP(3),
    "scheduled_at" TIMESTAMP(3),
    "retired_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "designs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_assets" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "size_id" TEXT,
    "container" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL DEFAULT 'image/png',
    "width_px" INTEGER,
    "height_px" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_sizes" (
    "design_id" TEXT NOT NULL,
    "size_id" TEXT NOT NULL,

    CONSTRAINT "design_sizes_pkey" PRIMARY KEY ("design_id","size_id")
);

-- CreateTable
CREATE TABLE "design_mediums" (
    "design_id" TEXT NOT NULL,
    "medium_id" TEXT NOT NULL,

    CONSTRAINT "design_mediums_pkey" PRIMARY KEY ("design_id","medium_id")
);

-- CreateTable
CREATE TABLE "merch_views" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "audience" "CollectionAudience" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "merch_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merch_view_designs" (
    "view_id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "merch_view_designs_pkey" PRIMARY KEY ("view_id","design_id")
);

-- CreateTable
CREATE TABLE "size_options" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "width_in" DECIMAL(5,2) NOT NULL,
    "height_in" DECIMAL(5,2) NOT NULL,
    "aspect_ratio" TEXT NOT NULL,
    "base_price_cents" INTEGER NOT NULL,
    "download_price_cents" INTEGER NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "size_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mediums" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "ink_profile" "InkProfile" NOT NULL,
    "kids_safe" BOOLEAN NOT NULL,
    "surcharge_cents" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "mediums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supply_items" (
    "id" TEXT NOT NULL,
    "medium_id" TEXT,
    "kind" "SupplyKind" NOT NULL DEFAULT 'supply_set',
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "set_size" INTEGER,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "price_cents" INTEGER NOT NULL,
    "kids_safe" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "supply_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compatibility_rules" (
    "id" TEXT NOT NULL,
    "size_id" TEXT,
    "medium_id" TEXT,
    "detail_level" "DetailLevel",
    "audience" "CollectionAudience",
    "allowed" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "compatibility_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uploads" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'received',
    "consent_accepted_at" TIMESTAMP(3) NOT NULL,
    "scan_results" JSONB,
    "delete_after" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversion_jobs" (
    "id" TEXT NOT NULL,
    "upload_id" TEXT NOT NULL,
    "detail_level" "DetailLevel" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'queued',
    "variant_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversion_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "user_id" TEXT,
    "guest_token" TEXT,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "id" TEXT NOT NULL,
    "cart_id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "size_id" TEXT NOT NULL,
    "medium_id" TEXT,
    "kit_type" "KitType" NOT NULL,
    "format" "KitFormat" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "add_on_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "unit_price_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "number" TEXT NOT NULL,
    "user_id" TEXT,
    "email" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'paid',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal_cents" INTEGER NOT NULL,
    "discount_cents" INTEGER NOT NULL DEFAULT 0,
    "shipping_cents" INTEGER NOT NULL DEFAULT 0,
    "tax_cents" INTEGER NOT NULL DEFAULT 0,
    "total_cents" INTEGER NOT NULL,
    "promo_code_id" TEXT,
    "shipping_address" JSONB,
    "billing_address" JSONB,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "design_id" TEXT,
    "design_title" TEXT NOT NULL,
    "rating" "DesignRating" NOT NULL,
    "size_label" TEXT NOT NULL,
    "medium_name" TEXT,
    "kit_type" "KitType" NOT NULL,
    "format" "KitFormat" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "line_total_cents" INTEGER NOT NULL,
    "options" JSONB NOT NULL DEFAULT '{}',
    "download_limit" INTEGER,
    "download_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "refunded_cents" INTEGER NOT NULL DEFAULT 0,
    "status" "PaymentStatus" NOT NULL DEFAULT 'pending',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_events" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "from_status" "OrderStatus",
    "to_status" "OrderStatus" NOT NULL,
    "actor_id" TEXT,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "address_id" TEXT,
    "address_snapshot" JSONB,
    "carrier" TEXT,
    "tracking_number" TEXT,
    "partner_ref" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "code" TEXT NOT NULL,
    "type" "PromoType" NOT NULL,
    "value" INTEGER NOT NULL,
    "minimum_cents" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3),
    "max_uses" INTEGER,
    "uses_count" INTEGER NOT NULL DEFAULT 0,
    "single_use_per_customer" BOOLEAN NOT NULL DEFAULT false,
    "excluded_collection_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_cases" (
    "id" TEXT NOT NULL,
    "subject_type" "ModerationSubject" NOT NULL,
    "subject_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ModerationStatus" NOT NULL DEFAULT 'open',
    "assigned_to" TEXT,
    "decision" "ModerationDecision",
    "decision_note" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("storefront","key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- CreateIndex
CREATE UNIQUE INDEX "users_apple_sub_key" ON "users"("apple_sub");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "magic_link_tokens_token_hash_key" ON "magic_link_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "magic_link_tokens_email_idx" ON "magic_link_tokens"("email");

-- CreateIndex
CREATE INDEX "addresses_user_id_idx" ON "addresses"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "collections_storefront_slug_key" ON "collections"("storefront", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "collections_id_audience_key" ON "collections"("id", "audience");

-- CreateIndex
CREATE UNIQUE INDEX "categories_storefront_collection_id_slug_key" ON "categories"("storefront", "collection_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "categories_id_collection_id_key" ON "categories"("id", "collection_id");

-- CreateIndex
CREATE INDEX "designs_storefront_status_audience_idx" ON "designs"("storefront", "status", "audience");

-- CreateIndex
CREATE INDEX "designs_category_id_idx" ON "designs"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "designs_storefront_slug_key" ON "designs"("storefront", "slug");

-- CreateIndex
CREATE INDEX "design_assets_design_id_kind_idx" ON "design_assets"("design_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "merch_views_storefront_slug_key" ON "merch_views"("storefront", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "size_options_code_key" ON "size_options"("code");

-- CreateIndex
CREATE UNIQUE INDEX "mediums_code_key" ON "mediums"("code");

-- CreateIndex
CREATE UNIQUE INDEX "supply_items_sku_key" ON "supply_items"("sku");

-- CreateIndex
CREATE INDEX "uploads_user_id_idx" ON "uploads"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "carts_guest_token_key" ON "carts"("guest_token");

-- CreateIndex
CREATE INDEX "carts_storefront_user_id_idx" ON "carts"("storefront", "user_id");

-- CreateIndex
CREATE INDEX "cart_items_cart_id_idx" ON "cart_items"("cart_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");

-- CreateIndex
CREATE INDEX "orders_storefront_status_idx" ON "orders"("storefront", "status");

-- CreateIndex
CREATE INDEX "orders_email_idx" ON "orders"("email");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_ref_key" ON "payments"("provider_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "order_status_events_order_id_idx" ON "order_status_events"("order_id");

-- CreateIndex
CREATE INDEX "shipments_order_id_idx" ON "shipments"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_storefront_code_key" ON "promo_codes"("storefront", "code");

-- CreateIndex
CREATE INDEX "moderation_cases_status_subject_type_idx" ON "moderation_cases"("status", "subject_type");

-- CreateIndex
CREATE INDEX "audit_logs_subject_type_subject_id_idx" ON "audit_logs"("subject_type", "subject_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_collection_id_audience_fkey" FOREIGN KEY ("collection_id", "audience") REFERENCES "collections"("id", "audience") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_category_id_collection_id_fkey" FOREIGN KEY ("category_id", "collection_id") REFERENCES "categories"("id", "collection_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_assets" ADD CONSTRAINT "design_assets_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_assets" ADD CONSTRAINT "design_assets_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_sizes" ADD CONSTRAINT "design_sizes_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_sizes" ADD CONSTRAINT "design_sizes_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_mediums" ADD CONSTRAINT "design_mediums_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_mediums" ADD CONSTRAINT "design_mediums_medium_id_fkey" FOREIGN KEY ("medium_id") REFERENCES "mediums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merch_view_designs" ADD CONSTRAINT "merch_view_designs_view_id_fkey" FOREIGN KEY ("view_id") REFERENCES "merch_views"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merch_view_designs" ADD CONSTRAINT "merch_view_designs_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_medium_id_fkey" FOREIGN KEY ("medium_id") REFERENCES "mediums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_rules" ADD CONSTRAINT "compatibility_rules_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_rules" ADD CONSTRAINT "compatibility_rules_medium_id_fkey" FOREIGN KEY ("medium_id") REFERENCES "mediums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversion_jobs" ADD CONSTRAINT "conversion_jobs_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "size_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_medium_id_fkey" FOREIGN KEY ("medium_id") REFERENCES "mediums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
