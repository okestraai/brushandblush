-- BUN-8 / CAT-7: the bundle_designs trigger only checks rows as they are written. When staff move a design out of the
-- couples audience (or it becomes a custom design), take it out of every kit so no kit row can point at a kids design.
CREATE OR REPLACE FUNCTION designs_leave_kits() RETURNS trigger AS $$
BEGIN
  IF NEW.audience <> 'couples' OR NEW.is_custom THEN
    DELETE FROM "bundle_designs" WHERE "design_id" = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER designs_leave_kits
  AFTER UPDATE OF audience, is_custom ON "designs"
  FOR EACH ROW
  WHEN (OLD.audience IS DISTINCT FROM NEW.audience OR OLD.is_custom IS DISTINCT FROM NEW.is_custom)
  EXECUTE FUNCTION designs_leave_kits();
