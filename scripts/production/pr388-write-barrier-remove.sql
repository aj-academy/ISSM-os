\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $remove$
DECLARE r regclass;
BEGIN
  FOR r IN SELECT relation FROM pr388_barrier.relations ORDER BY relation::text LOOP
    EXECUTE format('DROP TRIGGER pr388_block_row ON %s', r);
    EXECUTE format('DROP TRIGGER pr388_block_truncate ON %s', r);
  END LOOP;
END
$remove$;
DROP TABLE pr388_barrier.relations;
DROP FUNCTION pr388_barrier.reject_write();
DROP FUNCTION pr388_barrier.in_scope(name, jsonb);
DROP SCHEMA pr388_barrier;
COMMIT;
