-- Lead Desk keyset / stable default sort support (institution + created_at + id).
-- Supports deep pagination without expensive large OFFSET scans when cursor is used.
--
-- Rollout note: Supabase migration runner wraps DDL in a transaction, so this uses
-- IF NOT EXISTS (not CONCURRENTLY). Operators may pre-build online:
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_inst_created_id_idx ...
--
-- Rollback:
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_inst_created_id_idx;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE INDEX IF NOT EXISTS admission_leads_inst_created_id_idx
  ON public.admission_leads (institution_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
