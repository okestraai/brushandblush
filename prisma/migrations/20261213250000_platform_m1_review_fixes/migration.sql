-- platform-engineer: QA review M1 fixes (tasks/review-M1.md).
--  M1-F02 (MOD-10 vs ACC-4): deleting a user never cascades to uploads; a frozen (legal-hold) upload cannot be
--          deleted by anything, including a cascade from conversion jobs or a retention job.
--  M1-F03a: custom designs go with a hard-deleted owner (CASCADE) instead of SET NULL, which collided with
--          CHECK designs_custom_has_owner.
--  M1-F03b: audit_logs.actor_id is RESTRICT; users with audit history are tombstoned (users.deleted_at), so the
--          append-only trigger is never asked to null an actor.
--  M1-F13: refresh_tokens.rotated_at / grace_used_at for the concurrent-tab grace window.

-- DropForeignKey
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actor_id_fkey";

-- DropForeignKey
ALTER TABLE "designs" DROP CONSTRAINT "designs_owner_user_id_fkey";

-- DropForeignKey
ALTER TABLE "uploads" DROP CONSTRAINT "uploads_user_id_fkey";

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "grace_used_at" TIMESTAMP(3),
ADD COLUMN     "rotated_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: a frozen upload (known-CSAM match / legal hold, MOD-10) is never deleted. Releasing a hold is a
-- deliberate status change by the reporting procedure first.
CREATE FUNCTION "uploads_reject_frozen_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'frozen' THEN
    RAISE EXCEPTION 'upload % is frozen (legal hold, MOD-10) and cannot be deleted', OLD."id";
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER "uploads_frozen_no_delete"
  BEFORE DELETE ON "uploads"
  FOR EACH ROW EXECUTE FUNCTION "uploads_reject_frozen_delete"();
