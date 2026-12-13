-- CompatibilityRule: stable reason codes for analytics (configure_blocked) and format / kit-type
-- dimensions so "Shared needs 11 x 14 or larger" and supply reasons fit the same rule shape
-- (ux-designer contract request, 2026-12-13). Existing rows are backfilled; the seed rewrites them.
ALTER TABLE "compatibility_rules"
  ADD COLUMN "format" "KitFormat",
  ADD COLUMN "kit_type" "KitType",
  ADD COLUMN "reason_code" TEXT NOT NULL DEFAULT 'unspecified';
ALTER TABLE "compatibility_rules" ALTER COLUMN "reason_code" DROP DEFAULT;
