-- Unassigned lead visibility: Super Admin / Admissions Admin only.
-- Managers retain supervisory visibility of ASSIGNED leads via lead-ops, but
-- cannot SELECT or count unassigned rows. Restores fail-closed semantics and
-- keeps InitPlan wrapping for Lead Desk performance.
--
-- Apply on QA first; Production only with explicit approval.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_lead_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_app_user_is_active()
    AND public.current_user_has_module('ADMISSIONS')
    AND (
      public.is_admissions_module_admin()
      OR EXISTS (
        SELECT 1
        FROM public.admissions_staff_memberships m
        WHERE m.user_id = (SELECT auth.uid())
          AND m.institution_id = (SELECT public.current_app_user_institution_id())
          AND m.status = 'ACTIVE'
          AND m.role_code = 'ADMISSIONS_ADMIN'
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_admissions_unassigned_lead_viewer() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admissions_unassigned_lead_viewer() TO authenticated;

COMMENT ON FUNCTION public.is_admissions_unassigned_lead_viewer() IS
  'True for Global/Module Admissions Admin and staff ADMISSIONS_ADMIN only. Managers and counsellors cannot view unassigned leads.';

CREATE OR REPLACE FUNCTION public.admissions_lead_row_visible(p_assigned_to_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN NOT (SELECT public.is_admissions_leads_reader()) THEN false
      WHEN p_assigned_to_user_id IS NULL THEN
        (SELECT public.is_admissions_unassigned_lead_viewer())
      WHEN (SELECT public.is_admissions_lead_ops_manager()) THEN true
      ELSE (
        p_assigned_to_user_id = (SELECT auth.uid())
      )
    END;
$$;

COMMENT ON FUNCTION public.admissions_lead_row_visible(uuid) IS
  'Lead row visibility. Unassigned leads: Admissions Admin / module admin only. Assigned leads: lead-ops managers institution-wide; other readers only when assigned_to_user_id = auth.uid(). InitPlan-wrapped.';

ALTER POLICY admission_leads_select_reader
  ON public.admission_leads
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND public.admissions_lead_row_visible(assigned_to_user_id)
  );

-- Queue KPIs: Managers remain lead-ops for assigned supervisory counts, but
-- UNASSIGNED is forced to 0 unless the caller is an unassigned-lead viewer.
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
  v_can_view_unassigned boolean;
  v_counsellor_scoped boolean;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admissions_leads_reader() THEN
    RAISE EXCEPTION 'Forbidden: caller is not an authorized admissions reader'
      USING ERRCODE = '42501';
  END IF;

  v_institution_id := public.current_app_user_institution_id();
  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: caller has no active institution'
      USING ERRCODE = '42501';
  END IF;

  IF p_institution_id IS NULL OR p_institution_id IS DISTINCT FROM v_institution_id THEN
    RAISE EXCEPTION 'Forbidden: cross-institution access denied'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Forbidden: caller user mismatch'
      USING ERRCODE = '42501';
  END IF;

  v_is_lead_ops := public.is_admissions_lead_ops_manager();
  v_can_view_unassigned := public.is_admissions_unassigned_lead_viewer();
  IF NOT v_is_lead_ops AND COALESCE(p_counsellor_scoped, false) = false THEN
    RAISE EXCEPTION 'Forbidden: counsellors cannot access institution-wide lead counts'
      USING ERRCODE = '42501';
  END IF;
  v_counsellor_scoped := COALESCE(p_counsellor_scoped, false) OR (NOT v_is_lead_ops);

  SELECT jsonb_build_object(
    'ALL', count(*)::int,
    'MY', count(*) FILTER (WHERE l.assigned_to_user_id = v_uid)::int,
    'UNASSIGNED', (
      CASE
        WHEN v_counsellor_scoped OR NOT v_can_view_unassigned THEN 0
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
  'Lead Desk KPI queue counts. UNASSIGNED is visible only to Admissions Admin / module admin; Managers and counsellors get 0.';

-- Dashboard period counts: Managers exclude unassigned unless filtered to a specific assignee.
CREATE OR REPLACE FUNCTION public.count_admission_leads_created_in_range(
  p_institution_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_assigned_to_user_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_institution_id uuid;
  v_is_lead_ops boolean;
  v_can_view_unassigned boolean;
  v_assignee uuid;
  v_count integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admissions_leads_reader() THEN
    RAISE EXCEPTION 'Forbidden: caller is not an authorized admissions reader'
      USING ERRCODE = '42501';
  END IF;

  v_institution_id := public.current_app_user_institution_id();
  IF v_institution_id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: caller has no active institution'
      USING ERRCODE = '42501';
  END IF;

  IF p_institution_id IS NULL OR p_institution_id IS DISTINCT FROM v_institution_id THEN
    RAISE EXCEPTION 'Forbidden: cross-institution access denied'
      USING ERRCODE = '42501';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range'
      USING ERRCODE = '22023';
  END IF;

  v_is_lead_ops := public.is_admissions_lead_ops_manager();
  v_can_view_unassigned := public.is_admissions_unassigned_lead_viewer();
  IF NOT v_is_lead_ops THEN
    IF p_assigned_to_user_id IS NOT NULL AND p_assigned_to_user_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Forbidden: counsellors cannot count another portfolio'
        USING ERRCODE = '42501';
    END IF;
    v_assignee := v_uid;
  ELSE
    v_assignee := p_assigned_to_user_id;
  END IF;

  SELECT count(*)::integer
  INTO v_count
  FROM public.admission_leads l
  WHERE l.institution_id = v_institution_id
    AND l.deleted_at IS NULL
    AND l.created_at >= p_from
    AND l.created_at <= p_to
    AND (v_assignee IS NULL OR l.assigned_to_user_id = v_assignee)
    AND (
      v_can_view_unassigned
      OR l.assigned_to_user_id IS NOT NULL
    )
    AND public.operational_scope_visible(l.scope_id);

  RETURN COALESCE(v_count, 0);
END;
$$;

COMMENT ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid) IS
  'Dashboard period new-lead count. Unassigned rows excluded for callers who are not Admissions Admin / module admin.';
