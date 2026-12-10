-- ROLLBACK for 20261207120000_admissions_application_ownership_isolation.sql
-- QA only. Restores pre-ownership application SELECT/UPDATE policies and create/convert RPCs
-- from 20261101140000 / 20261202135537. Does not drop assigned_to_user_id data.
-- Confirm target project ref is wfjfqrhrvfxhtehipnwv before running.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP TRIGGER IF EXISTS admissions_leads_sync_application_owner ON public.admission_leads;
DROP FUNCTION IF EXISTS public.admissions_sync_application_owner_from_lead();
DROP FUNCTION IF EXISTS public.admissions_assign_application_owner(uuid, uuid, text);

DROP POLICY IF EXISTS admission_applications_select_reader ON public.admission_applications;
CREATE POLICY admission_applications_select_reader
  ON public.admission_applications
  FOR SELECT
  TO authenticated
  USING (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_applications_reader()
    AND public.admissions_operational_row_visible(campus_id)
  );

DROP POLICY IF EXISTS admission_applications_update_writer ON public.admission_applications;
CREATE POLICY admission_applications_update_writer
  ON public.admission_applications
  FOR UPDATE
  TO authenticated
  USING (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_applications_writer()
    AND public.admissions_operational_row_visible(campus_id)
  )
  WITH CHECK (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_applications_writer()
    AND public.admissions_operational_row_visible(campus_id)
  );

CREATE OR REPLACE FUNCTION public.admissions_application_visible_to_current_user(
  p_application_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admission_applications application
    WHERE application.id = p_application_id
      AND application.institution_id = public.current_app_user_institution_id()
      AND public.is_admissions_applications_reader()
      AND public.admissions_operational_row_visible(application.campus_id)
  );
$$;

DROP FUNCTION IF EXISTS public.admissions_application_row_visible(uuid);
DROP FUNCTION IF EXISTS public.is_admissions_unassigned_application_viewer();

-- Note: create_admission_application / convert_admission_lead must be restored from
-- the prior migration files if a full behavioral rollback is required. Column
-- assigned_to_user_id is retained (nullable) to avoid destructive data loss.
