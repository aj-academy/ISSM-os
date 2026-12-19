-- ISSM College OS
-- QA-Only InitPlan Optimization for public.admission_leads SELECT policy (admission_leads_select_reader).
--
-- Target:
--   QA Supabase project ONLY (wfjfqrhrvfxhtehipnwv).
--   DO NOT apply to Production (ulfpefapjpglqrqbmgxp) without separate approval and Production
--   policy compatibility verification.
--
-- Verified pre-migration QA policy (2026-12-19):
--   admission_leads_select_reader (PERMISSIVE, FOR SELECT, TO authenticated):
--     ((institution_id = (SELECT current_app_user_institution_id()))
--      AND (SELECT is_admissions_leads_reader())
--      AND admissions_lead_row_visible(assigned_to_user_id))
--
-- Root cause of 11s–25s Admin/Manager Lead Desk queries on QA:
--   admissions_lead_row_visible(assigned_to_user_id) takes a per-row column argument, preventing
--   PostgreSQL from hoisting the permission/role checks into a per-statement InitPlan. Every
--   scanned lead row re-evaluated is_admissions_leads_reader(), admissions_staff_memberships, and
--   is_admissions_portfolio_admin().
--
-- Fix (logically equivalent, fail-closed):
--   1. Add zero-argument STABLE SECURITY DEFINER helper public.admissions_can_read_all_institution_leads()
--      that evaluates the exact institution-wide branch of admissions_lead_row_visible():
--        is_admissions_leads_reader()
--        AND NOT EXISTS active COUNSELLOR membership for auth.uid() in current_app_user_institution_id()
--        AND is_admissions_portfolio_admin()
--   2. Rewrite admission_leads_select_reader using uncorrelated (select ...) InitPlans:
--        institution_id = (select public.current_app_user_institution_id())
--        and (select public.is_admissions_leads_reader())
--        and (
--          (select public.admissions_can_read_all_institution_leads())
--          or (
--            assigned_to_user_id is not null
--            and assigned_to_user_id = (select auth.uid())
--          )
--        )
--
-- Preserves:
--   - Exact visibility for Admissions Admin, Manager, Officer, Counsellors, Vendor, and other roles
--   - Active COUNSELLOR fail-closed override (always portfolio-scoped even if mis-tagged)
--   - RESTRICTIVE policy admission_leads_scope_guard (REAL/TEST isolation) untouched
--   - Zero table, column, index, data, or INSERT/UPDATE policy changes
--
-- Exact rollback SQL (also saved in docs/admissions/rollbacks/20261219130000_qa_admissions_leads_select_rls_initplan.rollback.sql):
--   begin;
--   alter policy admission_leads_select_reader
--     on public.admission_leads
--     to authenticated
--     using (
--       institution_id = (select public.current_app_user_institution_id())
--       and (select public.is_admissions_leads_reader())
--       and public.admissions_lead_row_visible(assigned_to_user_id)
--     );
--   drop function if exists public.admissions_can_read_all_institution_leads();
--   commit;

begin;

create or replace function public.admissions_can_read_all_institution_leads()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    (select public.is_admissions_leads_reader())
    and not exists (
      select 1
      from public.admissions_staff_memberships m
      where m.user_id = (select auth.uid())
        and m.institution_id = (select public.current_app_user_institution_id())
        and m.status = 'ACTIVE'
        and m.role_code = 'COUNSELLOR'
    )
    and (select public.is_admissions_portfolio_admin());
$$;

revoke all on function public.admissions_can_read_all_institution_leads() from public, anon;
grant execute on function public.admissions_can_read_all_institution_leads() to authenticated;

comment on function public.admissions_can_read_all_institution_leads() is
  'Zero-argument STABLE InitPlan helper matching the institution-wide visibility branch of admissions_lead_row_visible(). Active COUNSELLOR memberships always evaluate false (fail-closed).';

alter policy admission_leads_select_reader
  on public.admission_leads
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and (
      (select public.admissions_can_read_all_institution_leads())
      or (
        assigned_to_user_id is not null
        and assigned_to_user_id = (select auth.uid())
      )
    )
  );

commit;
