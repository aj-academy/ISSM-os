-- Exact Rollback for QA-only optimization:
--   docs/admissions/qa-only-migrations/20261219131500_qa_admission_leads_scope_guard_initplan.sql
--
-- Restores the exact original RESTRICTIVE policy admission_leads_scope_guard on QA
-- (wfjfqrhrvfxhtehipnwv) and removes the two InitPlan helper functions.

begin;

alter policy admission_leads_scope_guard
  on public.admission_leads
  to authenticated
  using (public.operational_scope_visible(scope_id))
  with check (public.operational_scope_visible(scope_id));

drop function if exists public.current_actor_visible_scope_ids();
drop function if exists public.current_actor_allows_null_scope();

commit;
