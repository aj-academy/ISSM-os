-- P0 Lead Desk: restore statement-level authorization without bypassing RLS.
-- Production currently invokes admissions_lead_row_visible once per candidate row.
-- QA has statement-level reader/manager/identity checks; Production lost them.
-- Do NOT apply to Production without explicit owner approval.
-- No indexes, grants, helper functions, write policies, or scope guards change.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

-- Fail closed if another release changed the helper whose logic is inlined below.
-- This exact definition hash was verified on both Production and QA on 2026-12-01.
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.admissions_lead_row_visible(uuid)'::regprocedure))
     IS DISTINCT FROM '40b7bcff3c0402f4c3fa98cfeedc36f1' THEN
    RAISE EXCEPTION 'Lead visibility helper changed; review authorization before applying';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'admission_leads'
      AND policyname = 'admission_leads_select_reader'
      AND cmd = 'SELECT' AND roles = ARRAY['authenticated']::name[]
      AND md5(qual) IN (
        'b34c6355f1b361c20de4039e521f367a', -- verified Production policy
        'ac2259b2ca0fdac0e7d35c75d0ccab5f'  -- verified QA policy
      )
  ) THEN
    RAISE EXCEPTION 'Expected authenticated lead SELECT policy missing; review before applying';
  END IF;
END;
$$;

ALTER POLICY admission_leads_select_reader
  ON public.admission_leads
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND CASE
      WHEN NOT (SELECT public.is_admissions_leads_reader()) THEN false
      WHEN (SELECT public.is_admissions_lead_ops_manager()) THEN true
      ELSE (
        assigned_to_user_id IS NOT NULL
        AND assigned_to_user_id = (SELECT auth.uid())
      )
    END
  );

-- Rollback (only if the preflight policy snapshot still matches the incident):
-- ALTER POLICY admission_leads_select_reader ON public.admission_leads
-- TO authenticated USING (
--   institution_id = public.current_app_user_institution_id()
--   AND public.admissions_lead_row_visible(assigned_to_user_id)
-- );
-- operational_scope_visible(scope_id) remains row-dependent and unchanged.
