-- ISSM College OS — Academic Setup soft-delete for single-campus Academics Admins
-- Migration: 20261218200000_academic_setup_single_campus_admin_soft_delete.sql
--
-- 20261218180000 is already applied. Do not edit or re-run it.
-- That migration required an Academics Admin to hold ACTIVE access on every
-- ACTIVE campus before soft-deleting or restoring institution-wide masters
-- (programmes, academic years, semesters, subjects, specializations).
-- A single-campus Academics Admin therefore received
-- SETUP_DELETE_INSTITUTION_SCOPE_FORBIDDEN.
--
-- This replacement keeps:
--   active user + is_academic_admin() (GSA included) + institution id
--   campus isolation inside soft_delete/restore for batches, sections, houses
--   dependency blocks, soft-delete columns, and no table DELETE grant
-- It removes only the every-active-campus requirement.

begin;

create or replace function public.current_app_user_can_manage_institution_academic_masters()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  if public.is_global_super_admin() then
    return true;
  end if;
  if not public.is_academic_admin() then
    return false;
  end if;
  if v_institution_id is null then
    return false;
  end if;
  return true;
end;
$$;

comment on function public.current_app_user_can_manage_institution_academic_masters() is
  'True for an active GSA or Academics Admin in their institution. Institution-wide Academic Setup soft-delete/restore does not require access to every campus. Campus-scoped batches, sections, and houses stay isolated in the delete/restore RPCs.';

revoke all on function public.current_app_user_can_manage_institution_academic_masters() from public, anon;
grant execute on function public.current_app_user_can_manage_institution_academic_masters() to authenticated;

commit;
