-- Exact Rollback for QA-only migration:
--   supabase/migrations/20261219130000_qa_admissions_leads_select_rls_initplan.sql
--
-- Restores the exact pre-migration QA admission_leads_select_reader policy
-- captured on 2026-12-19 from QA project wfjfqrhrvfxhtehipnwv and removes the
-- additive zero-argument helper function.

begin;

alter policy admission_leads_select_reader
  on public.admission_leads
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and public.admissions_lead_row_visible(assigned_to_user_id)
  );

drop function if exists public.admissions_can_read_all_institution_leads();

commit;
