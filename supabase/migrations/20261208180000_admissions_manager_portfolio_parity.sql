-- Forward: Admissions Manager operational portfolio parity with Admissions Admin.
-- Expands is_admissions_portfolio_admin() to ACTIVE ADMISSIONS_MANAGER staff.
-- Cascades automatically to:
--   is_admissions_unassigned_{lead,application}_viewer
--   admissions_{lead,application,applicant}_row_visible
--   admissions_assign_application_owner authorization gate
-- Does NOT grant team invite, deletion requests, lead-source catalogue, vendor,
-- or stage/R1 waiver powers. Preserves COUNSELLOR assignee isolation and
-- operational_scope_visible REAL/TEST isolation from PR #411.
-- Do not rewrite prior ownership migrations.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.is_admissions_portfolio_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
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
          AND m.role_code IN ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_admissions_portfolio_admin() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_admissions_portfolio_admin() TO authenticated;

COMMENT ON FUNCTION public.is_admissions_portfolio_admin() IS
  'True for Global/Module Admissions Admin and staff ADMISSIONS_ADMIN or ADMISSIONS_MANAGER. Counsellors and other staff are excluded. Used for portfolio browse, unassigned visibility, and assign/reassign.';

-- Keep thin wrappers explicit for call-site clarity (still delegate to portfolio admin).
CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_application_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_admissions_portfolio_admin();
$$;

CREATE OR REPLACE FUNCTION public.is_admissions_unassigned_lead_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_admissions_portfolio_admin();
$$;

COMMENT ON FUNCTION public.is_admissions_unassigned_application_viewer() IS
  'Unassigned application visibility for portfolio admins (ADMISSIONS_ADMIN / ADMISSIONS_MANAGER / module/GSA).';

COMMENT ON FUNCTION public.is_admissions_unassigned_lead_viewer() IS
  'Unassigned lead visibility for portfolio admins (ADMISSIONS_ADMIN / ADMISSIONS_MANAGER / module/GSA).';

COMMENT ON FUNCTION public.admissions_lead_row_visible(uuid) IS
  'Lead portfolio visibility. Admin/Manager/GSA: all rows. Others: only assigned_to_user_id = auth.uid(). Unassigned: portfolio admin only. Counsellor membership beats platform admin.';

COMMENT ON FUNCTION public.admissions_application_row_visible(uuid) IS
  'Application portfolio visibility. Admin/Manager/GSA: all rows. Others: only current assignee. Unassigned: portfolio admin only. No Reviewer institution-wide portfolio browse.';
