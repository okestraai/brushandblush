-- Reverse of 20261213220000_commerce_checkout. Drops commerce-lane tables and columns.
DROP TABLE IF EXISTS "event_enquiries";
DROP TABLE IF EXISTS "order_problems";
DROP TABLE IF EXISTS "download_events";
DROP TABLE IF EXISTS "promo_redemptions";
DROP TABLE IF EXISTS "dead_letter_jobs";
DROP TABLE IF EXISTS "webhook_events";
DROP TABLE IF EXISTS "checkout_sessions";
DROP INDEX IF EXISTS "orders_checkout_session_id_key";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "access_token_hash", DROP COLUMN IF EXISTS "checkout_session_id";
ALTER TABLE "shipments" DROP CONSTRAINT IF EXISTS "shipments_shipping_cents_nonneg", DROP CONSTRAINT IF EXISTS "shipments_destination_range",
  DROP COLUMN IF EXISTS "dead_lettered_at", DROP COLUMN IF EXISTS "destination", DROP COLUMN IF EXISTS "last_error",
  DROP COLUMN IF EXISTS "method_code", DROP COLUMN IF EXISTS "problem_reason", DROP COLUMN IF EXISTS "shipping_cents",
  DROP COLUMN IF EXISTS "submit_attempts";
ALTER TABLE "order_items" DROP COLUMN IF EXISTS "file_status", DROP COLUMN IF EXISTS "files_ready_at",
  DROP COLUMN IF EXISTS "first_downloaded_at", DROP COLUMN IF EXISTS "png_file_key", DROP COLUMN IF EXISTS "print_file_key",
  DROP COLUMN IF EXISTS "print_regenerations";
ALTER TABLE "carts" DROP COLUMN IF EXISTS "promo_code", DROP COLUMN IF EXISTS "supply_choices";
ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "cart_items_supply_set_values", DROP CONSTRAINT IF EXISTS "cart_items_quantity_pos",
  DROP COLUMN IF EXISTS "supply_set", DROP COLUMN IF EXISTS "updated_at";
ALTER TABLE "size_options" DROP CONSTRAINT IF EXISTS "size_options_second_copy_cents_nonneg",
  DROP COLUMN IF EXISTS "second_copy_cents";
