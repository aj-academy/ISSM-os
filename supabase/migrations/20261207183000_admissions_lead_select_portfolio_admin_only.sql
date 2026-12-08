-- Align lead SELECT policy with portfolio-admin + assignee isolation.
-- QA still had an older inline lead-ops manager SELECT policy.
-- Forward-only; depends on 20261207180000 helpers.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP POLICY IF EXISTS admission_leads_select_reader ON public.admission_leads;
CREATE POLICY admission_leads_select_reader
  ON public.admission_leads
  FOR SELECT
  TO authenticated
  USING (
    institution_id = (SELECT public.current_app_user_institution_id())
    AND (SELECT public.is_admissions_leads_reader())
    AND public.admissions_lead_row_visible(assigned_to_user_id)
  );

COMMENT ON POLICY admission_leads_select_reader ON public.admission_leads IS
  'Lead SELECT: institution + leads reader + admissions_lead_row_visible (Admin/GSA or current assignee).';
