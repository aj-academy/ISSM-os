-- ROLLBACK for 20261207180000_admissions_ownership_admin_assignee_hardening.sql
-- Restores 20261207120000 application visibility helpers (managers/reviewers still
-- institution-wide for assigned apps). Does not drop assigned_to_user_id.
-- QA only. Confirm project ref wfjfqrhrvfxhtehipnwv before running.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP TRIGGER IF EXISTS admissions_applications_guard_owner_mutation ON public.admission_applications;
DROP FUNCTION IF EXISTS public.admissions_guard_application_owner_mutation();

DROP POLICY IF EXISTS admission_applicants_select_reader ON public.admission_applicants;
CREATE POLICY admission_applicants_select_reader
  ON public.admission_applicants
  FOR SELECT
  TO authenticated
  USING (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_applications_reader()
  );

DROP FUNCTION IF EXISTS public.admissions_applicant_row_visible(uuid);
DROP FUNCTION IF EXISTS public.is_admissions_portfolio_admin();

-- Re-apply application helpers from 20261207120000 by re-running that migration's
-- function definitions manually if a full behavioral rollback is required.
-- Lead visibility should be restored from the pre-hardening definition that was
-- active on the target environment before 20261207180000.
