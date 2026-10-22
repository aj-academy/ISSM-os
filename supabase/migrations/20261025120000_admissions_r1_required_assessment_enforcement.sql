-- Forward repair for 20261024120000_admissions_r1_progression.sql.
--
-- The original BEFORE INSERT trigger copied a cited MET or legacy PASS and
-- returned before checking the rest of the offering. A closer could insert
-- COMPLETED / MET_PASS, or COMPLETED / LEGACY_ASSESSMENT_PASS, while another
-- required programme assessment was missing, failed, pending, cancelled, or
-- belonged to another application.
--
-- This replaces the trigger function in place. It does not rewrite stored
-- decisions and it does not add an update grant or a delete grant. There is no down migration.
-- Recovery: apply this file after 20261024120000. Decisions already stored
-- under the old function are not re-checked; none are expected because that
-- migration had not been applied when this repair was written. Do not add a
-- delete grant to remove a bad row.
--
-- Canonical required-assessment rule, matching
-- admission_application_selection_gate_ok / the confirmation gate:
--   ACTIVE + REQUIRED mappings on the application's offering, same institution.
--   The latest COMPLETED attempt (highest attempt_number) must be a valid PASS.
-- This repair also requires that PASS to carry a score at or above the
-- attempt's own pass_marks and a non-null evaluated_at. The selection gate
-- still trusts result = PASS alone. INACTIVE mappings are not mandatory.
-- CANCELLED, NO_SHOW, and SCHEDULED attempts are not PASS evidence.
--
-- admission_met_tests has no offering column. The applicable offering is
-- admission_applications.admission_program_offering_id. The MET attempt must
-- still match the application's applicant, application, and institution.

create or replace function public.admission_required_assessments_satisfied(
  p_institution_id uuid,
  p_application_id uuid
) returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_offering uuid;
  v_map record;
  v_attempt public.admission_assessment_attempts%rowtype;
begin
  select a.admission_program_offering_id
    into v_offering
  from public.admission_applications a
  where a.id = p_application_id
    and a.institution_id = p_institution_id;
  if not found or v_offering is null then
    return false;
  end if;

  for v_map in
    select pa.id
    from public.admission_program_assessments pa
    where pa.institution_id = p_institution_id
      and pa.admission_program_offering_id = v_offering
      and pa.status = 'ACTIVE'
      and pa.requirement_level = 'REQUIRED'
  loop
    select * into v_attempt
    from public.admission_assessment_attempts attempt
    where attempt.application_id = p_application_id
      and attempt.program_assessment_id = v_map.id
      and attempt.institution_id = p_institution_id
      and attempt.attempt_status = 'COMPLETED'
    order by attempt.attempt_number desc
    limit 1;
    if not found
      or v_attempt.result is distinct from 'PASS'
      or v_attempt.score is null
      or v_attempt.evaluated_at is null
      or v_attempt.score < v_attempt.pass_marks
    then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

revoke all on function public.admission_required_assessments_satisfied(uuid, uuid)
  from public, anon, authenticated;

comment on function public.admission_required_assessments_satisfied(uuid, uuid) is
  'True when every ACTIVE REQUIRED programme assessment on the application offering has a latest COMPLETED PASS with score at or above that attempt pass mark. Zero required mappings returns true. Not granted to clients.';

create or replace function public.admission_r1_decisions_enforce()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.admission_applications%rowtype;
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_assessment public.admission_assessment_attempts%rowtype;
  v_mapping public.admission_program_assessments%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: r1 actor';
  end if;

  if exists (
    select 1
    from public.admission_met_attempts a
    where a.application_id = new.application_id
      and a.institution_id = new.institution_id
      and a.status in ('SCHEDULED', 'IN_PROGRESS')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: cancel the active MET link before deciding R1';
  end if;

  new.decided_by := auth.uid();
  new.decided_at := now();

  if new.decision = 'NOT_REQUIRED' then
    if not public.is_admissions_r1_admin() then
      raise exception 'ADMISSIONS_FORBIDDEN: r1 waiver';
    end if;
    if exists (
      select 1
      from public.admission_met_attempts a
      join public.admission_met_tests t on t.id = a.met_test_id
      where a.application_id = new.application_id
        and a.institution_id = new.institution_id
        and a.status = 'SUBMITTED'
        and a.result = 'PASS'
        and a.score is not null
        and a.submitted_at is not null
        and a.percentage is not null
        and a.percentage >= t.pass_mark
    ) then
      raise exception 'ADMISSIONS_VALIDATION: a MET pass is on record; complete R1 instead of waiving it';
    end if;
    new.basis := 'ADMIN_WAIVER';
    new.met_attempt_id := null;
    new.assessment_attempt_id := null;
    new.evidence_score := null;
    new.evidence_max_score := null;
    new.evidence_percentage := null;
    new.evidence_result := null;
    new.evidence_submitted_at := null;
    return new;
  end if;

  if new.decision is distinct from 'COMPLETED' then
    raise exception 'ADMISSIONS_VALIDATION: unsupported R1 decision';
  end if;
  if not public.is_admissions_r1_closer() then
    raise exception 'ADMISSIONS_FORBIDDEN: r1 complete';
  end if;
  if exists (
    select 1
    from public.admission_met_attempts a
    where a.application_id = new.application_id
      and a.institution_id = new.institution_id
      and a.status = 'PENDING_REVIEW'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: MET is awaiting review and has no score';
  end if;

  select * into v_app
  from public.admission_applications
  where id = new.application_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: application was not found for this institution';
  end if;

  if new.basis = 'MET_PASS' then
    select * into v_attempt
    from public.admission_met_attempts
    where id = new.met_attempt_id
      and institution_id = new.institution_id
      and application_id = new.application_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence was not found';
    end if;
    if v_attempt.applicant_id is distinct from v_app.applicant_id then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence does not belong to this applicant';
    end if;
    select * into v_test
    from public.admission_met_tests
    where id = v_attempt.met_test_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: MET test was not found';
    end if;
    if v_attempt.status is distinct from 'SUBMITTED'
      or v_attempt.result is distinct from 'PASS'
      or v_attempt.score is null
      or v_attempt.percentage is null
      or v_attempt.submitted_at is null
      or v_attempt.percentage < v_test.pass_mark
    then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence is incomplete';
    end if;
    if exists (
      select 1
      from public.admission_met_attempts later
      where later.application_id = new.application_id
        and later.institution_id = new.institution_id
        and later.id is distinct from v_attempt.id
        and later.status = 'SUBMITTED'
        and later.submitted_at is not null
        and later.submitted_at > v_attempt.submitted_at
    ) then
      raise exception 'ADMISSIONS_VALIDATION: MET pass evidence is stale';
    end if;
    if not public.admission_required_assessments_satisfied(new.institution_id, new.application_id) then
      raise exception 'ADMISSIONS_VALIDATION: required programme assessments are not all passed';
    end if;
    new.assessment_attempt_id := null;
    new.reason := null;
    new.evidence_score := v_attempt.score;
    new.evidence_max_score := v_attempt.max_score;
    new.evidence_percentage := v_attempt.percentage;
    new.evidence_result := 'PASS';
    new.evidence_submitted_at := v_attempt.submitted_at;
    return new;
  end if;

  if new.basis = 'LEGACY_ASSESSMENT_PASS' then
    select * into v_assessment
    from public.admission_assessment_attempts
    where id = new.assessment_attempt_id
      and institution_id = new.institution_id
      and application_id = new.application_id;
    if not found
      or v_assessment.result is distinct from 'PASS'
      or v_assessment.attempt_status is distinct from 'COMPLETED'
      or v_assessment.score is null
      or v_assessment.evaluated_at is null
      or v_assessment.score < v_assessment.pass_marks
    then
      raise exception 'ADMISSIONS_VALIDATION: assessment pass evidence is incomplete';
    end if;
    select * into v_mapping
    from public.admission_program_assessments
    where id = v_assessment.program_assessment_id
      and institution_id = new.institution_id;
    if not found
      or v_mapping.status is distinct from 'ACTIVE'
      or v_mapping.requirement_level is distinct from 'REQUIRED'
      or v_mapping.admission_program_offering_id is distinct from v_app.admission_program_offering_id
    then
      raise exception 'ADMISSIONS_VALIDATION: assessment pass evidence is not a required mapping for this offering';
    end if;
    if exists (
      select 1
      from public.admission_assessment_attempts later
      where later.application_id = new.application_id
        and later.institution_id = new.institution_id
        and later.program_assessment_id = v_assessment.program_assessment_id
        and later.attempt_status = 'COMPLETED'
        and later.attempt_number > v_assessment.attempt_number
    ) then
      raise exception 'ADMISSIONS_VALIDATION: assessment pass evidence is stale';
    end if;
    if not public.admission_required_assessments_satisfied(new.institution_id, new.application_id) then
      raise exception 'ADMISSIONS_VALIDATION: required programme assessments are not all passed';
    end if;
    new.met_attempt_id := null;
    new.reason := null;
    new.evidence_score := v_assessment.score;
    new.evidence_max_score := v_assessment.maximum_marks;
    new.evidence_percentage := null;
    new.evidence_result := 'PASS';
    new.evidence_submitted_at := v_assessment.evaluated_at;
    return new;
  end if;

  raise exception 'ADMISSIONS_VALIDATION: unsupported R1 basis';
end;
$$;

revoke all on function public.admission_r1_decisions_enforce() from public, anon, authenticated;
