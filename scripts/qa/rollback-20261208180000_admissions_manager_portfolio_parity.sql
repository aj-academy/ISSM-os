-- Rollback for 20261208180000_admissions_manager_portfolio_parity.sql
-- Restores Admin-only is_admissions_portfolio_admin() from
-- 20261207180000_admissions_ownership_admin_assignee_hardening.sql.
-- Non-destructive: does not touch data rows.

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
          AND m.role_code = 'ADMISSIONS_ADMIN'
      )
    );
$$;

COMMENT ON FUNCTION public.is_admissions_portfolio_admin() IS
  'True for Global/Module Admissions Admin and staff ADMISSIONS_ADMIN only. Managers and other staff are excluded.';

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
