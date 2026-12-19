-- P0 Production Performance Optimization: RLS InitPlan wrapping for Email Center
--
-- Evidence from Production (18 Dec 2026, ulfpefapjpglqrqbmgxp):
--   With 26,903 EMAIL rows in public.admission_communication_jobs:
--     - service_role paginated history (25 rows + count=exact): 323 ms
--     - authenticated Lead Ops paginated history (25 rows + count=exact): 8,426 ms (57014 statement timeout)
--
-- Root cause:
--   admission_communication_jobs_select and admission_communication_attempts_select
--   evaluated public.current_app_user_institution_id() and
--   public.is_admissions_lead_ops_manager() per row without scalar InitPlan wrapping.
--
-- Wrapping both helpers in (select ...) evaluates them ONCE per statement instead
-- of once per row, keeping authenticated Email Center queries fast beyond 100,000+
-- rows while preserving 100% identical RLS authorization and REAL/TEST isolation.

begin;

-- 1. public.admission_communication_jobs (InitPlan-wrapped policies)
drop policy if exists admission_communication_jobs_select on public.admission_communication_jobs;
create policy admission_communication_jobs_select
  on public.admission_communication_jobs
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_communication_jobs_insert on public.admission_communication_jobs;
create policy admission_communication_jobs_insert
  on public.admission_communication_jobs
  for insert
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_communication_jobs_update on public.admission_communication_jobs;
create policy admission_communication_jobs_update
  on public.admission_communication_jobs
  for update
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

-- 2. public.admission_communication_attempts (InitPlan-wrapped policy)
drop policy if exists admission_communication_attempts_select on public.admission_communication_attempts;
create policy admission_communication_attempts_select
  on public.admission_communication_attempts
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

-- 3. Scoped composite partial index for 100k+ Email Center queries under REAL/TEST isolation
create index if not exists admission_communication_jobs_email_inst_scope_created_idx
  on public.admission_communication_jobs (institution_id, scope_id, created_at desc)
  where channel = 'EMAIL';

commit;
