-- P0 2026-12-12: Admissions queue KPI single-pass counts + Duplicate Inbox InitPlan
--
-- Production incident (Jacob ~20k assigned leads):
--   - 4–8 concurrent exact COUNT heads timed out (~12–14s, PostgreSQL 57014)
--   - Duplicate Inbox queue-counts failed under the same pool pressure
--   - Lead Detail nested embeds competed with COUNT storms
--
-- This migration:
--   1) Adds SECURITY DEFINER single-pass queue aggregation for service_role only
--      (app must call loadServiceLeadReadAccess / assert authz before invoke).
--   2) InitPlan-wraps Duplicate Inbox SELECT helpers (same pattern as PR #357).
--   3) Adds a covering partial index for assignee + follow-up KPI filters.
--
-- DO NOT apply to Production until reviewed and allowlisted.
-- QA apply first. App code falls back to indexed heads when the RPC is absent.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. Covering index for assignee portfolio queue predicates
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS admission_leads_active_assignee_followup_idx
  ON public.admission_leads (institution_id, assigned_to_user_id, next_follow_up_at)
  INCLUDE (status, scope_id)
  WHERE deleted_at IS NULL;

COMMENT ON INDEX public.admission_leads_active_assignee_followup_idx IS
  'Supports counsellor portfolio ALL / NEEDS_FOLLOW_UP / OVERDUE KPI counts without nested RLS.';

-- ---------------------------------------------------------------------------
-- 2. Single-pass scoped queue counts (service_role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.count_admission_lead_queues_scoped(
  p_institution_id uuid,
  p_actor_user_id uuid,
  p_assigned_to_user_id uuid,
  p_scope_ids uuid[],
  p_include_unscoped boolean,
  p_today_start timestamptz,
  p_today_end timestamptz,
  p_lead_ids uuid[] DEFAULT NULL,
  p_counsellor_scoped boolean DEFAULT false,
  p_profile text DEFAULT 'full'
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile text := lower(coalesce(p_profile, 'full'));
  v_result jsonb;
BEGIN
  IF p_institution_id IS NULL OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: institution and actor required' USING ERRCODE = '42501';
  END IF;

  -- Scope filter mirrors applyLeadReadAccess:
  --   TEST actors: scope_id IN p_scope_ids
  --   REAL/UNKNOWN: scope_id IS NULL OR scope_id IN p_scope_ids
  -- p_assigned_to_user_id clamps counsellors to their portfolio; managers pass NULL.
  -- MY always uses p_actor_user_id (manager "my leads" vs institution ALL).
  SELECT jsonb_build_object(
    'ALL', count(*)::int,
    'MY', CASE
      WHEN v_profile = 'dashboard' THEN 0
      WHEN p_assigned_to_user_id IS NOT NULL THEN count(*)::int
      ELSE count(*) FILTER (WHERE l.assigned_to_user_id = p_actor_user_id)::int
    END,
    'UNASSIGNED', CASE
      WHEN coalesce(p_counsellor_scoped, false) OR p_assigned_to_user_id IS NOT NULL THEN 0
      ELSE count(*) FILTER (
        WHERE l.assigned_to_user_id IS NULL
          AND l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
      )::int
    END,
    'ASSIGNED', CASE
      WHEN v_profile = 'dashboard' OR coalesce(p_counsellor_scoped, false) OR p_assigned_to_user_id IS NOT NULL THEN 0
      ELSE count(*) FILTER (WHERE l.assigned_to_user_id IS NOT NULL)::int
    END,
    'QUALIFIED', CASE
      WHEN v_profile = 'dashboard' THEN 0
      ELSE count(*) FILTER (WHERE l.status = 'QUALIFIED')::int
    END,
    'CONVERTED', CASE
      WHEN v_profile = 'dashboard' THEN 0
      ELSE count(*) FILTER (WHERE l.status = 'CONVERTED')::int
    END,
    'NEEDS_FOLLOW_UP', count(*) FILTER (
      WHERE l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        AND l.next_follow_up_at IS NOT NULL
        AND l.next_follow_up_at >= p_today_start
        AND l.next_follow_up_at <= p_today_end
    )::int,
    'OVERDUE', count(*) FILTER (
      WHERE l.status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        AND l.next_follow_up_at IS NOT NULL
        AND l.next_follow_up_at < p_today_start
    )::int
  )
  INTO v_result
  FROM public.admission_leads l
  WHERE l.institution_id = p_institution_id
    AND l.deleted_at IS NULL
    AND (p_lead_ids IS NULL OR l.id = ANY (p_lead_ids))
    AND (
      p_assigned_to_user_id IS NULL
      OR l.assigned_to_user_id = p_assigned_to_user_id
    )
    AND (
      CASE
        WHEN coalesce(p_include_unscoped, false) = false THEN
          l.scope_id = ANY (coalesce(p_scope_ids, ARRAY[]::uuid[]))
        WHEN coalesce(cardinality(p_scope_ids), 0) = 0 THEN
          l.scope_id IS NULL
        ELSE
          l.scope_id IS NULL OR l.scope_id = ANY (p_scope_ids)
      END
    );

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.count_admission_lead_queues_scoped(
  uuid, uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], boolean, text
) IS
  'Single-pass Lead Desk / dashboard KPI counts. SECURITY DEFINER for service_role after app authz (actor, institution, assignee, REAL/TEST scope). Never grant to authenticated/anon.';

REVOKE ALL ON FUNCTION public.count_admission_lead_queues_scoped(
  uuid, uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], boolean, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.count_admission_lead_queues_scoped(
  uuid, uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], boolean, text
) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Duplicate Inbox SELECT InitPlan (PR #357 pattern)
-- Preserves the Production/QA authorization contract from
-- 20261003210000_admissions_closing_source_duplicate_inbox.sql:
-- ops managers OR source managers only. No recorded_by (column absent in QA/Prod).
-- Does not expand counsellor / generic leads-reader SELECT access.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admission_lead_duplicate_submissions_select
  ON public.admission_lead_duplicate_submissions;

CREATE POLICY admission_lead_duplicate_submissions_select
  ON public.admission_lead_duplicate_submissions FOR SELECT TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND (
      (SELECT public.is_admissions_lead_ops_manager())
      OR
      (SELECT public.is_admissions_lead_source_manager())
    )
  );
