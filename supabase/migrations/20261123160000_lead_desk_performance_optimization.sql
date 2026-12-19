-- ISSM College OS — Lead Desk Performance Optimization (Production-Hardened)
-- Migration: 20261123160000_lead_desk_performance_optimization.sql
--
-- Objectives:
--   1. Provide consolidated single-pass queue counts RPC (get_admission_lead_queue_counts)
--      under SECURITY INVOKER with strict server-side identity, institution, role, and
--      TEST/REAL scope isolation checks to eliminate 8 PostgREST count roundtrips (57014).
--   2. Add partial index for unassigned active leads ordered by created_at DESC (including status).
--   3. Add partial index for assigned active leads ordered by (assigned_to_user_id, created_at DESC).
--   4. Add composite partial index for status-filtered active leads ordered by created_at DESC.
--   5. Enable pg_trgm and add GIN trigram indexes across all 6 search columns
--      (first_name, middle_name, last_name, lead_number, mobile, email).
--
-- Production Non-Blocking Rollout Strategy:
--   Because Supabase's /database/migrations API executes migrations inside a single
--   transaction block (where PostgreSQL prohibits CREATE INDEX CONCURRENTLY), this migration:
--     a) Sets a strict 5-second lock_timeout so index DDL fails fast and NEVER queues behind
--        a long-running lock to block live lead intake or admissions updates.
--     b) Uses deterministic IF NOT EXISTS index names so operators can pre-build all indexes
--        online with zero write blocking (ShareUpdateExclusiveLock) via CREATE INDEX CONCURRENTLY
--        outside a transaction prior to running the migration ledger registration.
--
-- Rollback Instructions:
--   DROP FUNCTION IF EXISTS public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean);
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_unassigned_created_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_active_assignee_created_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_inst_status_created_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_first_name_trgm_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_middle_name_trgm_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_last_name_trgm_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_lead_number_trgm_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_mobile_trgm_idx;
--   DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_email_trgm_idx;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Trigram extension for substring search (ILIKE '%term%')
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Partial index for unassigned active leads ordered by created_at DESC (covers status filter & count)
CREATE INDEX IF NOT EXISTS admission_leads_unassigned_created_idx
  ON public.admission_leads (institution_id, created_at DESC, status)
  WHERE (deleted_at IS NULL AND assigned_to_user_id IS NULL);

-- 3. Partial index for assigned active leads (My Leads & Assigned Leads page + count)
CREATE INDEX IF NOT EXISTS admission_leads_active_assignee_created_idx
  ON public.admission_leads (institution_id, assigned_to_user_id, created_at DESC)
  WHERE (deleted_at IS NULL AND assigned_to_user_id IS NOT NULL);

-- 4. Composite partial index for status-filtered active leads ordered by created_at DESC
CREATE INDEX IF NOT EXISTS admission_leads_inst_status_created_idx
  ON public.admission_leads (institution_id, status, created_at DESC)
  WHERE (deleted_at IS NULL);

-- 5. GIN Trigram indexes across all 6 search columns in postgrestIlikeOr
CREATE INDEX IF NOT EXISTS admission_leads_first_name_trgm_idx
  ON public.admission_leads USING gin (first_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS admission_leads_middle_name_trgm_idx
  ON public.admission_leads USING gin (middle_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS admission_leads_last_name_trgm_idx
  ON public.admission_leads USING gin (last_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS admission_leads_lead_number_trgm_idx
  ON public.admission_leads USING gin (lead_number gin_trgm_ops);

CREATE INDEX IF NOT EXISTS admission_leads_mobile_trgm_idx
  ON public.admission_leads USING gin (mobile gin_trgm_ops);

CREATE INDEX IF NOT EXISTS admission_leads_email_trgm_idx
  ON public.admission_leads USING gin (email gin_trgm_ops);

-- 6. Consolidated single-pass KPI counts RPC (SECURITY INVOKER — preserves table RLS & scope_id isolation)
CREATE OR REPLACE FUNCTION public.get_admission_lead_queue_counts(
  p_institution_id uuid,
  p_user_id uuid,
  p_today_start timestamptz,
  p_today_end timestamptz,
  p_lead_ids uuid[] DEFAULT NULL,
  p_counsellor_scoped boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_institution_id uuid;
  v_is_lead_ops boolean;
  v_counsellor_scoped boolean;
  v_result jsonb;
BEGIN
  -- 1. Deny anonymous, inactive, or non-Admissions callers fail-closed
  IF v_uid IS NULL OR NOT public.is_admissions_leads_reader() THEN
    RAISE EXCEPTION 'Forbidden: caller is not an authorized admissions reader'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Verify institution membership from authenticated server-side identity
  v_institution_id := public.current_app_user_institution_id();
  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: caller has no active institution'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Reject caller-supplied user/institution parameter spoofing
  IF p_institution_id IS NULL OR p_institution_id IS DISTINCT FROM v_institution_id THEN
    RAISE EXCEPTION 'Forbidden: cross-institution access denied'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Forbidden: caller user mismatch'
      USING ERRCODE = '42501';
  END IF;

  -- 4. Enforce counsellor isolation: counsellors cannot access institution-wide counts
  v_is_lead_ops := public.is_admissions_lead_ops_manager();
  IF NOT v_is_lead_ops AND COALESCE(p_counsellor_scoped, false) = false THEN
    RAISE EXCEPTION 'Forbidden: counsellors cannot access institution-wide lead counts'
      USING ERRCODE = '42501';
  END IF;
  v_counsellor_scoped := COALESCE(p_counsellor_scoped, false) OR (NOT v_is_lead_ops);

  -- 5. Single-pass aggregation under SECURITY INVOKER
  --    PostgreSQL automatically enforces table RLS (admission_leads_select_reader and
  --    admission_leads_scope_guard / operational_scope_visible(scope_id) for TEST/REAL isolation).
  SELECT jsonb_build_object(
    'ALL', count(*)::int,
    'MY', count(*) FILTER (WHERE l.assigned_to_user_id = v_uid)::int,
    'UNASSIGNED', (
      CASE
        WHEN v_counsellor_scoped THEN 0
        ELSE count(*) FILTER (
          WHERE l.assigned_to_user_id IS NULL
            AND l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        )::int
      END
    ),
    'ASSIGNED', (
      CASE
        WHEN v_counsellor_scoped THEN 0
        ELSE count(*) FILTER (WHERE l.assigned_to_user_id IS NOT NULL)::int
      END
    ),
    'QUALIFIED', count(*) FILTER (WHERE l.status = 'QUALIFIED')::int,
    'CONVERTED', count(*) FILTER (WHERE l.status = 'CONVERTED')::int,
    'NEEDS_FOLLOW_UP', count(*) FILTER (
      WHERE l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        AND l.next_follow_up_at >= p_today_start
        AND l.next_follow_up_at <= p_today_end
    )::int,
    'OVERDUE', count(*) FILTER (
      WHERE l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        AND l.next_follow_up_at < p_today_start
    )::int
  )
  INTO v_result
  FROM public.admission_leads l
  WHERE l.institution_id = v_institution_id
    AND l.deleted_at IS NULL
    AND (p_lead_ids IS NULL OR l.id = ANY(p_lead_ids))
    AND (NOT v_counsellor_scoped OR (l.assigned_to_user_id IS NOT NULL AND l.assigned_to_user_id = v_uid));

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean) IS
  'Consolidated single-pass Lead Desk KPI queue counts. Runs as SECURITY INVOKER so table RLS (institution isolation, counsellor portfolio scope, and TEST/REAL operational_scope_visible) is strictly enforced alongside explicit server-side auth.uid() parameter validation.';

REVOKE ALL ON FUNCTION public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean)
  FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean)
  TO authenticated;
