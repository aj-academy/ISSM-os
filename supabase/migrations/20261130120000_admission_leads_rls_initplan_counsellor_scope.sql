-- Lead Desk SELECT RLS InitPlan (counsellor-scope + operational scope guard)
--
-- Audit (QA wfjfqrhrvfxhtehipnwv, 2026-11-30):
--   Authenticated PostgREST list of 100 leads: ~3–6s (pageMs logs).
--   Same window via service_role: ~300ms.
--   Root cause: per-row re-evaluation of STABLE helpers in RLS (no InitPlan wrap).
--
-- Fix:
--   1) Wrap row-independent helpers in (select ...) inside admissions_lead_row_visible.
--   2) InitPlan-wrap institution helper on admission_leads_select_reader.
--   3) InitPlan-wrap operational_scope_visible on admission_leads_scope_guard.
--   4) Covering index for institution-wide created_at desk sorts.
--
-- Preserves counsellor assignment scope semantics from 20261113130000.
-- Apply on QA first; Production only with explicit approval.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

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
      WHEN (SELECT public.is_admissions_lead_ops_manager()) THEN true
      WHEN (
        SELECT EXISTS (
          SELECT 1
          FROM public.admissions_staff_memberships m
          WHERE m.user_id = (SELECT auth.uid())
            AND m.institution_id = (SELECT public.current_app_user_institution_id())
            AND m.status = 'ACTIVE'
            AND m.role_code = 'COUNSELLOR'
        )
      ) THEN (
        p_assigned_to_user_id IS NOT NULL
        AND p_assigned_to_user_id = (SELECT auth.uid())
      )
      ELSE true
    END;
$$;

ALTER POLICY admission_leads_select_reader
  ON public.admission_leads
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND public.admissions_lead_row_visible(assigned_to_user_id)
  );

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'admission_leads'
      AND policyname = 'admission_leads_scope_guard'
  ) THEN
    EXECUTE $policy$
      ALTER POLICY admission_leads_scope_guard
        ON public.admission_leads
        TO authenticated
        USING ((SELECT public.operational_scope_visible(scope_id)))
        WITH CHECK ((SELECT public.operational_scope_visible(scope_id)))
    $policy$;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS admission_leads_inst_created_idx
  ON public.admission_leads (institution_id, created_at DESC)
  WHERE (deleted_at IS NULL);

COMMENT ON FUNCTION public.admissions_lead_row_visible(uuid) IS
  'Lead row visibility for Admissions readers. Counsellors: assigned_to_user_id = auth.uid(). Lead-ops managers: institution-wide. InitPlan-wrapped helpers for Lead Desk list performance.';
