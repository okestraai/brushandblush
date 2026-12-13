-- commerce-engineer (M3/M4/M8): pricing columns, checkout sessions, webhook idempotency, downloads,
-- fulfilment retries + dead letters, promo redemptions, order problems, event enquiries. Additive only.
-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "supply_set" INTEGER,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "carts" ADD COLUMN     "promo_code" TEXT,
ADD COLUMN     "supply_choices" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "file_status" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN     "files_ready_at" TIMESTAMP(3),
ADD COLUMN     "first_downloaded_at" TIMESTAMP(3),
ADD COLUMN     "png_file_key" TEXT,
ADD COLUMN     "print_file_key" TEXT,
ADD COLUMN     "print_regenerations" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "access_token_hash" TEXT,
ADD COLUMN     "checkout_session_id" TEXT;

-- AlterTable
ALTER TABLE "shipments" ADD COLUMN     "dead_lettered_at" TIMESTAMP(3),
ADD COLUMN     "destination" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "method_code" TEXT,
ADD COLUMN     "problem_reason" TEXT,
ADD COLUMN     "shipping_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "submit_attempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "size_options" ADD COLUMN     "second_copy_cents" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "checkout_sessions" (
    "id" TEXT NOT NULL,
    "storefront" "Storefront" NOT NULL DEFAULT 'main',
    "cart_id" TEXT,
    "user_id" TEXT,
    "email" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_session_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "access_token_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "snapshot" JSONB NOT NULL,
    "subtotal_cents" INTEGER NOT NULL,
    "discount_cents" INTEGER NOT NULL,
    "shipping_cents" INTEGER NOT NULL,
    "tax_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "order_id" TEXT,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dead_letter_jobs" (
    "id" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "error" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "dead_letter_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" TEXT NOT NULL,
    "promo_code_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "download_events" (
    "id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "file" TEXT NOT NULL,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "download_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_problems" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "photo_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'open',
    "outcome" TEXT,
    "resolved_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "order_problems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_enquiries" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "head_count" INTEGER NOT NULL,
    "event_date" TIMESTAMP(3),
    "design_id" TEXT,
    "message" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_provider_session_id_key" ON "checkout_sessions"("provider_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_idempotency_key_key" ON "checkout_sessions"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_order_id_key" ON "checkout_sessions"("order_id");

-- CreateIndex
CREATE INDEX "checkout_sessions_cart_id_idx" ON "checkout_sessions"("cart_id");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_source_event_id_key" ON "webhook_events"("source", "event_id");

-- CreateIndex
CREATE INDEX "dead_letter_jobs_queue_resolved_at_idx" ON "dead_letter_jobs"("queue", "resolved_at");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_promo_code_id_email_key" ON "promo_redemptions"("promo_code_id", "email");

-- CreateIndex
CREATE INDEX "download_events_order_item_id_idx" ON "download_events"("order_item_id");

-- CreateIndex
CREATE INDEX "order_problems_order_id_idx" ON "order_problems"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_checkout_session_id_key" ON "orders"("checkout_session_id");

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promo_code_id_fkey" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "download_events" ADD CONSTRAINT "download_events_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_problems" ADD CONSTRAINT "order_problems_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written CHECKs
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_supply_set_values" CHECK ("supply_set" IS NULL OR "supply_set" IN (12, 24));
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_pos" CHECK ("quantity" > 0);
ALTER TABLE "size_options" ADD CONSTRAINT "size_options_second_copy_cents_nonneg" CHECK ("second_copy_cents" >= 0);
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_shipping_cents_nonneg" CHECK ("shipping_cents" >= 0);
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_destination_range" CHECK ("destination" IN (0, 1));
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_cents_nonneg" CHECK (
  "subtotal_cents" >= 0 AND "discount_cents" >= 0 AND "shipping_cents" >= 0 AND "tax_cents" >= 0 AND "total_cents" >= 0);
ALTER TABLE "order_problems" ADD CONSTRAINT "order_problems_kind_values" CHECK ("kind" IN ('damaged', 'misprinted', 'missing_items', 'faulty_file'));
ALTER TABLE "event_enquiries" ADD CONSTRAINT "event_enquiries_head_count_pos" CHECK ("head_count" > 0);
