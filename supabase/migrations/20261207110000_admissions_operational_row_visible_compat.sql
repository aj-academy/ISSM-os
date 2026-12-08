-- ISSM College OS
-- Production compatibility: restore Admissions-only operational visibility helper.
--
-- Context:
--   QA/main define public.admissions_operational_row_visible(uuid) via
--   20261101140000_admissions_institution_wide_operational_visibility.sql.
--   Production currently has operational_row_campus_visible(uuid) (campus-gated
--   Academics semantics) but is missing the Admissions cross-campus helper.
--   PR #411 ownership migrations depend on admissions_operational_row_visible.
--
-- Scope (minimal):
--   CREATE OR REPLACE the helper + grants/comment only.
--   Does NOT rewrite historical policies from 20261101140000.
--   Does NOT alter Academics campus isolation (operational_row_campus_visible).
--   Institution isolation remains in table policies / ownership helpers.
--
-- Safe on QA: idempotent CREATE OR REPLACE matching the live QA definition.

do $$
begin
  if to_regprocedure('public.is_global_super_admin()') is null
     or to_regprocedure('public.current_app_user_is_active()') is null
     or to_regprocedure('public.is_admissions_active_staff()') is null then
    raise exception
      'admissions_operational_row_visible compat requires is_global_super_admin, current_app_user_is_active, and is_admissions_active_staff';
  end if;
end $$;

create or replace function public.admissions_operational_row_visible(p_campus_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- p_campus_id is intentionally unused: destination campus is not a permission
  -- boundary for Admissions staff. Institution + role stay in table policies.
  if public.is_global_super_admin() then
    return true;
  end if;
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  return public.is_admissions_active_staff();
end;
$$;

comment on function public.admissions_operational_row_visible(uuid) is
  'Admissions module only. True for GSA and active Admissions staff regardless of row campus_id (including NULL). Academics continues to use operational_row_campus_visible. Institution isolation remains in table policies.';

revoke all on function public.admissions_operational_row_visible(uuid) from public, anon;
grant execute on function public.admissions_operational_row_visible(uuid) to authenticated;
