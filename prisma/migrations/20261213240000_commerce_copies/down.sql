-- Reverse of 20261213240000_commerce_copies. Lines without a format get `solo` back before NOT NULL returns.
UPDATE "cart_items" SET "format" = 'solo' WHERE "format" IS NULL;
UPDATE "order_items" SET "format" = 'solo' WHERE "format" IS NULL;
ALTER TABLE "cart_items" ALTER COLUMN "format" SET NOT NULL;
ALTER TABLE "order_items" ALTER COLUMN "format" SET NOT NULL;
ALTER TABLE "size_options" DROP CONSTRAINT IF EXISTS "size_options_additional_copy_cents_nonneg";
ALTER TABLE "size_options" DROP COLUMN IF EXISTS "additional_copy_cents";
