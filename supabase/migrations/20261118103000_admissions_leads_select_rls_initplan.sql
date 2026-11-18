-- ISSM College OS
-- Phase 5A (Option A): RLS InitPlan optimization for public.admission_leads SELECT policy.
--
-- Confirmed live QA bottleneck:
--   Live QA admission_leads_select_reader (from 20261113130000 / 20261113140000) calls
--   public.admissions_lead_row_visible(assigned_to_user_id), a non-inlinable STABLE
--   SECURITY DEFINER function taking a row column. PostgreSQL must evaluate it once per
--   scanned row, running both is_admissions_leads_reader() and is_admissions_lead_ops_manager()
--   (~30 table lookups / 4.4-8.3ms per row) and causing SQLSTATE 57014 timeouts at scale.
--
-- Fix (100% semantically equivalent to admissions_lead_row_visible(assigned_to_user_id)):
--   Inline the exact boolean truth table into admission_leads_select_reader and wrap all
--   four row-independent helpers in uncorrelated scalar subqueries (select ...) so
--   PostgreSQL hoists them into per-statement InitPlans (evaluated 1x per statement),
--   while preserving the row-dependent fail-closed counsellor assignment predicate:
--     assigned_to_user_id is not null and assigned_to_user_id = (select auth.uid())
--
-- Preserves:
--   - Policy name: admission_leads_select_reader
--   - Table / command / mode: public.admission_leads, FOR SELECT, PERMISSIVE
--   - Target role: authenticated
--   - Admin & Manager central cross-campus visibility across the institution
--   - Counsellor fail-closed visibility (own assigned leads only; unassigned & peer leads denied)
--   - Inactive staff, non-Admissions user, and cross-institution denial
--   - Leaves public.admissions_lead_row_visible(uuid) and all other policies/indexes/RPCs untouched
--
-- Governance:
--   Do NOT apply to Production without explicit QA verification, schema alignment, and approval.
--
-- Rollback (exact QA inverse):
--   alter policy admission_leads_select_reader
--     on public.admission_leads
--     to authenticated
--     using (
--       institution_id = public.current_app_user_institution_id()
--       and public.admissions_lead_row_visible(assigned_to_user_id)
--     );

alter policy admission_leads_select_reader
  on public.admission_leads
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and (
      (select public.is_admissions_lead_ops_manager())
      or (
        assigned_to_user_id is not null
        and assigned_to_user_id = (select auth.uid())
      )
    )
  );
