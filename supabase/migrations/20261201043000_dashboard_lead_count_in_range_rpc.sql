-- Dashboard period lead count RPC
--
-- Exact PostgREST head counts on admission_leads under RLS were returning empty
-- error bodies (Next.js Console Error: "Dashboard lead count failed") under
-- Command Center load. Single-pass SECURITY DEFINER count with the same auth
-- guards as get_admission_lead_queue_counts avoids per-row RLS re-evaluation.
--
-- Apply on QA first; Production only with explicit approval.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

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
  IF NOT v_is_lead_ops THEN
    -- Counsellors may only count their own portfolio.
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
    AND public.operational_scope_visible(l.scope_id);

  RETURN COALESCE(v_count, 0);
END;
$$;

COMMENT ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid) IS
  'Dashboard period new-lead count. SECURITY DEFINER with auth.uid institution/role guards and operational_scope_visible; counsellors are portfolio-scoped.';

REVOKE ALL ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid)
  FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid)
  TO authenticated;
