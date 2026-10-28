-- Assessment child rows follow the parent application.
--
-- Before: staff in the institution could read official marks, answers,
-- monitoring events, evaluation events, legacy assessment results, and R1
-- evidence even when operational_row_campus_visible hid that application.
-- After: the same role checks remain, and the parent application must be
-- visible. A null campus stays hidden from staff who have an assigned campus.
-- Institution-wide staff with no campus row, and a global super admin, keep
-- the access operational_row_campus_visible already grants.
--
-- The helpers are SECURITY DEFINER and read the parent directly, so a child
-- policy does not re-enter RLS on admission_applications or
-- admission_met_attempts. They do not grant a new role any access.
--
-- Unchanged on purpose: admission_met_tests, admission_met_questions,
-- admission_assessment_definitions, and admission_program_assessments are
-- institution catalogs. They are not children of one application.
-- service_role keeps BYPASSRLS, so token submission and official evaluation
-- functions are unchanged. No score or decision row is updated.
--
-- Rollback: recreate the previous policies from 20261004230000,
-- 20261025140000, 20261025150000, 20260925150000, and 20261024150000, then
-- drop the two helpers below. Do not delete assessment rows.

create or replace function public.admissions_application_visible_to_current_user(
  p_application_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_applications application
    where application.id = p_application_id
      and application.institution_id = public.current_app_user_institution_id()
      and public.is_admissions_applications_reader()
      and public.operational_row_campus_visible(application.campus_id)
  );
$$;

revoke all on function public.admissions_application_visible_to_current_user(uuid)
  from public, anon;
grant execute on function public.admissions_application_visible_to_current_user(uuid)
  to authenticated;

comment on function public.admissions_application_visible_to_current_user(uuid) is
  'SECURITY DEFINER. True when the current user may select that application: same institution, admissions reader, and operational_row_campus_visible. Does not widen role access.';

create or replace function public.admissions_met_attempt_visible_to_current_user(
  p_attempt_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_met_attempts attempt
    where attempt.id = p_attempt_id
      and attempt.institution_id = public.current_app_user_institution_id()
      and public.admissions_application_visible_to_current_user(attempt.application_id)
  );
$$;

revoke all on function public.admissions_met_attempt_visible_to_current_user(uuid)
  from public, anon;
grant execute on function public.admissions_met_attempt_visible_to_current_user(uuid)
  to authenticated;

comment on function public.admissions_met_attempt_visible_to_current_user(uuid) is
  'SECURITY DEFINER. True when the MET attempt belongs to the current institution and its application is visible. Bypasses attempt RLS to avoid recursion.';

-- MET attempts. SELECT stays writer or lead-ops. Writes stay writer only.
drop policy if exists admission_met_attempts_staff_select on public.admission_met_attempts;
create policy admission_met_attempts_staff_select
  on public.admission_met_attempts
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_met_attempts_staff_write on public.admission_met_attempts;
create policy admission_met_attempts_staff_write
  on public.admission_met_attempts
  for all
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.admissions_application_visible_to_current_user(application_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.admissions_application_visible_to_current_user(application_id)
  );

-- Answers hold submitted responses and marks. No authenticated write is added.
drop policy if exists admission_met_attempt_answers_staff_select
  on public.admission_met_attempt_answers;
create policy admission_met_attempt_answers_staff_select
  on public.admission_met_attempt_answers
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
    and public.admissions_met_attempt_visible_to_current_user(attempt_id)
  );

drop policy if exists admission_met_monitoring_events_staff_select
  on public.admission_met_monitoring_events;
create policy admission_met_monitoring_events_staff_select
  on public.admission_met_monitoring_events
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
    and public.admissions_met_attempt_visible_to_current_user(attempt_id)
  );

alter table public.admission_met_evaluation_events force row level security;

drop policy if exists admission_met_evaluation_events_staff_select
  on public.admission_met_evaluation_events;
create policy admission_met_evaluation_events_staff_select
  on public.admission_met_evaluation_events
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
    and public.admissions_met_attempt_visible_to_current_user(attempt_id)
  );

-- Legacy per-application results. Existing role checks stay.
drop policy if exists admission_assessment_attempts_select_reader
  on public.admission_assessment_attempts;
create policy admission_assessment_attempts_select_reader
  on public.admission_assessment_attempts
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_reader()
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_assessment_attempts_insert_scheduler
  on public.admission_assessment_attempts;
create policy admission_assessment_attempts_insert_scheduler
  on public.admission_assessment_attempts
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_assessment_scheduler()
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_assessment_attempts_update_ops
  on public.admission_assessment_attempts;
create policy admission_assessment_attempts_update_ops
  on public.admission_assessment_attempts
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_assessment_scheduler()
      or public.is_admissions_assessment_evaluator()
    )
    and public.admissions_application_visible_to_current_user(application_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_assessment_scheduler()
      or public.is_admissions_assessment_evaluator()
    )
    and public.admissions_application_visible_to_current_user(application_id)
  );

-- R1 stores the assessment evidence score for an application.
drop policy if exists admission_r1_decisions_select on public.admission_r1_decisions;
create policy admission_r1_decisions_select
  on public.admission_r1_decisions
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_r1_decisions_insert on public.admission_r1_decisions;
create policy admission_r1_decisions_insert
  on public.admission_r1_decisions
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_application_visible_to_current_user(application_id)
    and (
      (decision = 'COMPLETED' and public.is_admissions_r1_closer())
      or (decision = 'NOT_REQUIRED' and public.is_admissions_r1_admin())
    )
  );

drop policy if exists admission_r1_decision_events_select
  on public.admission_r1_decision_events;
create policy admission_r1_decision_events_select
  on public.admission_r1_decision_events
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.admissions_application_visible_to_current_user(application_id)
  );
