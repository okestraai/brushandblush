-- Reverse of 20261213260000_custom_outlines. Data in the dropped columns (scan quality, crop, variants) is lost;
-- uploads themselves and their legal-hold status stay (platform's uploads_frozen_no_delete is untouched).
DROP TRIGGER IF EXISTS "users_legal_hold_stays_frozen" ON "users";
DROP FUNCTION IF EXISTS "users_legal_hold_guard"();
DROP TRIGGER IF EXISTS "uploads_legal_hold_locked" ON "uploads";
DROP FUNCTION IF EXISTS "uploads_legal_hold_guard"();
ALTER TABLE "conversion_jobs" DROP CONSTRAINT IF EXISTS "conversion_jobs_orientation";
ALTER TABLE "uploads" DROP CONSTRAINT IF EXISTS "uploads_regenerations_nonneg";
ALTER TABLE "conversion_jobs" DROP COLUMN "crop", DROP COLUMN "orientation", DROP COLUMN "seed", DROP COLUMN "is_regeneration",
  DROP COLUMN "variants", DROP COLUMN "withheld_count", DROP COLUMN "failure", DROP COLUMN "started_at", DROP COLUMN "finished_at",
  DROP COLUMN "duration_ms", DROP COLUMN "notify_on_recovery", DROP COLUMN "notified_at";
ALTER TABLE "uploads" DROP COLUMN "consent_version", DROP COLUMN "consent_ip", DROP COLUMN "normalized_key", DROP COLUMN "width_px",
  DROP COLUMN "height_px", DROP COLUMN "quality", DROP COLUMN "warnings", DROP COLUMN "regenerations_used", DROP COLUMN "review_reply_by",
  DROP COLUMN "outcome_emailed_at", DROP COLUMN "deletion_requested_at";
