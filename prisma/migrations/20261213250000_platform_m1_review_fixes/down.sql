-- Reverse of 20261213250000_platform_m1_review_fixes. Restores the M1 foreign keys (which let account deletion
-- cascade away legal-hold uploads), so it refuses while any frozen upload exists, like the Phase 2 down.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "uploads" WHERE "status" = 'frozen') THEN
    RAISE EXCEPTION 'Refusing to roll back: frozen uploads are legal holds (MOD-10). Resolve them first.';
  END IF;
END $$;

DROP TRIGGER IF EXISTS "uploads_frozen_no_delete" ON "uploads";
DROP FUNCTION IF EXISTS "uploads_reject_frozen_delete"();

ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actor_id_fkey";
ALTER TABLE "designs" DROP CONSTRAINT "designs_owner_user_id_fkey";
ALTER TABLE "uploads" DROP CONSTRAINT "uploads_user_id_fkey";

ALTER TABLE "designs" ADD CONSTRAINT "designs_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "users" DROP COLUMN IF EXISTS "deleted_at";
ALTER TABLE "refresh_tokens" DROP COLUMN IF EXISTS "rotated_at", DROP COLUMN IF EXISTS "grace_used_at";
