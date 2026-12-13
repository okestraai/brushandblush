-- custom-outline-engineer: custom photo-to-outline (PRD §6, MOD-8..17, CUS-1..9). Additive only.

-- AlterTable
ALTER TABLE "uploads" ADD COLUMN     "consent_version" TEXT,
ADD COLUMN     "consent_ip" TEXT,
ADD COLUMN     "normalized_key" TEXT,
ADD COLUMN     "width_px" INTEGER,
ADD COLUMN     "height_px" INTEGER,
ADD COLUMN     "quality" JSONB,
ADD COLUMN     "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "regenerations_used" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "review_reply_by" TIMESTAMP(3),
ADD COLUMN     "outcome_emailed_at" TIMESTAMP(3),
ADD COLUMN     "deletion_requested_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "conversion_jobs" ADD COLUMN     "crop" JSONB,
ADD COLUMN     "orientation" TEXT NOT NULL DEFAULT 'portrait',
ADD COLUMN     "seed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_regeneration" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "variants" JSONB,
ADD COLUMN     "withheld_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "failure" TEXT,
ADD COLUMN     "started_at" TIMESTAMP(3),
ADD COLUMN     "finished_at" TIMESTAMP(3),
ADD COLUMN     "duration_ms" INTEGER,
ADD COLUMN     "notify_on_recovery" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notified_at" TIMESTAMP(3);

ALTER TABLE "uploads" ADD CONSTRAINT "uploads_regenerations_nonneg" CHECK ("regenerations_used" >= 0);
ALTER TABLE "conversion_jobs" ADD CONSTRAINT "conversion_jobs_orientation" CHECK ("orientation" IN ('portrait', 'landscape'));

-- Hand-written legal hold (MOD-10), on top of platform's uploads_frozen_no_delete:
--  * a frozen upload keeps its status, owner and storage key and is never marked deleted;
--  * an account with a frozen upload cannot be re-enabled.
-- Releasing a hold is a deliberate act of the written reporting procedure, done in a transaction that sets
-- `SET LOCAL bb.legal_release = 'on'` (also how tests clean up their own rows).
CREATE FUNCTION "uploads_legal_hold_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'frozen' AND coalesce(current_setting('bb.legal_release', true), '') <> 'on' THEN
    IF NEW."status" <> 'frozen' OR NEW."storage_key" <> OLD."storage_key" OR NEW."user_id" <> OLD."user_id"
       OR NEW."deleted_at" IS NOT NULL OR NEW."frozen_at" IS DISTINCT FROM OLD."frozen_at" THEN
      RAISE EXCEPTION 'upload % is frozen (legal hold, MOD-10): status, owner, storage and deletion are locked', OLD."id";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "uploads_legal_hold_locked"
  BEFORE UPDATE ON "uploads"
  FOR EACH ROW EXECUTE FUNCTION "uploads_legal_hold_guard"();

CREATE FUNCTION "users_legal_hold_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."disabled_at" IS NOT NULL AND NEW."disabled_at" IS NULL
     AND coalesce(current_setting('bb.legal_release', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM "uploads" u WHERE u."user_id" = OLD."id" AND u."status" = 'frozen') THEN
    RAISE EXCEPTION 'user % has an upload under legal hold (MOD-10) and stays frozen', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "users_legal_hold_stays_frozen"
  BEFORE UPDATE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "users_legal_hold_guard"();
