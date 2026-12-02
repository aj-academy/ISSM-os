\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE SCHEMA pr388_barrier;
REVOKE ALL ON SCHEMA pr388_barrier FROM PUBLIC;

CREATE FUNCTION pr388_barrier.in_scope(relation name, row_data jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
BEGIN
  IF row_data->>'institution_id' IS DISTINCT FROM 'fc4973e1-e90b-4fb4-87f0-790646b0f7e0' THEN
    RETURN false;
  END IF;
  CASE relation
    WHEN 'institution_email_drafts' THEN RETURN row_data->>'module_code' = 'ADMISSIONS';
    WHEN 'notification_events' THEN RETURN left(row_data->>'source_entity_type', 10) = 'ADMISSION_';
    WHEN 'notifications' THEN
      RETURN left(row_data->>'category', 11) = 'ADMISSIONS_' OR EXISTS (
        SELECT FROM public.notification_events e
        WHERE e.id = (row_data->>'event_id')::uuid AND left(e.source_entity_type::text, 10) = 'ADMISSION_');
    WHEN 'push_deliveries' THEN
      RETURN EXISTS (SELECT FROM public.notifications n
        WHERE n.id = (row_data->>'notification_id')::uuid
          AND pr388_barrier.in_scope('notifications', to_jsonb(n)));
    ELSE RETURN true;
  END CASE;
END;
$$;
REVOKE ALL ON FUNCTION pr388_barrier.in_scope(name, jsonb) FROM PUBLIC;

CREATE FUNCTION pr388_barrier.reject_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'TRUNCATE disabled during Admissions maintenance' USING ERRCODE = '55000';
  END IF;
  IF ((TG_OP <> 'INSERT' AND pr388_barrier.in_scope(TG_TABLE_NAME, to_jsonb(OLD)))
      OR (TG_OP <> 'DELETE' AND pr388_barrier.in_scope(TG_TABLE_NAME, to_jsonb(NEW))))
     AND NOT (session_user = 'postgres' AND current_setting('role') = 'none'
       AND coalesce(current_setting('app.pr388_reset_operator', true), '') = 'enabled') THEN
    RAISE EXCEPTION 'ISSM Admissions writes are temporarily paused' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION pr388_barrier.reject_write() FROM PUBLIC;

CREATE TABLE pr388_barrier.relations (relation regclass PRIMARY KEY);
INSERT INTO pr388_barrier.relations
SELECT c.oid::regclass
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
  AND (c.relname ~ '^admissions?_' OR c.relname IN
    ('notifications', 'notification_events', 'push_deliveries', 'institution_email_drafts'))
  AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid
    AND a.attname = 'institution_id' AND a.attnum > 0 AND NOT a.attisdropped);

DO $install$
DECLARE r regclass;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.institutions
                 WHERE id = 'fc4973e1-e90b-4fb4-87f0-790646b0f7e0' AND name = 'ISSM') THEN
    RAISE EXCEPTION 'Missing ISSM institution';
  END IF;
  FOR r IN SELECT relation FROM pr388_barrier.relations ORDER BY relation::text LOOP
    EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE', r);
  END LOOP;
  FOR r IN SELECT relation FROM pr388_barrier.relations ORDER BY relation::text LOOP
    EXECUTE format('CREATE TRIGGER pr388_block_row BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION pr388_barrier.reject_write()', r);
    EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER pr388_block_row', r);
    EXECUTE format('CREATE TRIGGER pr388_block_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION pr388_barrier.reject_write()', r);
    EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER pr388_block_truncate', r);
  END LOOP;
END
$install$;
COMMIT;
