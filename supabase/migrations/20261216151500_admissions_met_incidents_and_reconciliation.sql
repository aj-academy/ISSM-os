-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 2: MET Incidents & Reconciliation)
--
-- 1. Server-side 3-strike tab-switch incident tracking on admission_met_attempts:
--    - 1st confirmed incident: WARNING
--    - 2nd confirmed incident: FINAL_WARNING
--    - 3rd confirmed incident: AUTO_SUBMITTED + PENDING_REVIEW + FLAGGED_AUTO_SUBMITTED
--    - Deduplicates related TAB_HIDDEN / WINDOW_BLUR / FULLSCREEN_EXIT events.
--    - Persists across refresh and reconnection.
-- 2. Malpractice administrative review RPC (CLEARED / CONFIRMED_MALPRACTICE).
-- 3. Updates admission_r1_decisions_enforce() so unreviewed or confirmed
--    malpractice attempts CANNOT satisfy admission progression.
-- 4. Adds overdue MET attempt reconciliation RPC (service_role).
-- 5. Persists retest_reason and retest_authorized_by directly on attempts.
-- =============================================================================

alter table public.admission_met_attempts
  add column if not exists tab_switch_incident_count integer not null default 0,
  add column if not exists last_tab_switch_incident_at timestamptz,
  add column if not exists malpractice_status text not null default 'NONE',
  add column if not exists malpractice_reviewed_by uuid references public.users (id) on delete restrict,
  add column if not exists malpractice_reviewed_at timestamptz,
  add column if not exists malpractice_review_remarks text,
  add column if not exists retest_reason text,
  add column if not exists retest_authorized_by uuid references public.users (id) on delete restrict;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_met_attempts_tab_switch_count_check'
  ) then
    alter table public.admission_met_attempts
      add constraint admission_met_attempts_tab_switch_count_check
      check (tab_switch_incident_count >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_met_attempts_malpractice_status_check'
  ) then
    alter table public.admission_met_attempts
      add constraint admission_met_attempts_malpractice_status_check
      check (
        malpractice_status in (
          'NONE',
          'FLAGGED_AUTO_SUBMITTED',
          'UNDER_REVIEW',
          'CLEARED',
          'CONFIRMED_MALPRACTICE'
        )
      );
  end if;
end $$;

alter table public.admission_met_monitoring_events
  add column if not exists incident_number integer,
  add column if not exists deduplicated boolean not null default false;

create index if not exists admission_met_attempts_overdue_reconcile_idx
  on public.admission_met_attempts (status, deadline_at, token_expires_at)
  where status in ('SCHEDULED', 'IN_PROGRESS');

create index if not exists admission_met_attempts_malpractice_review_idx
  on public.admission_met_attempts (institution_id, malpractice_status)
  where malpractice_status in ('FLAGGED_AUTO_SUBMITTED', 'UNDER_REVIEW');

-- ---------------------------------------------------------------------------
-- Server-side deduplicated tab-switch incident engine (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_met_record_tab_incident(
  p_token_hash text,
  p_event_type text,
  p_dedup_window_seconds integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_is_switch_event boolean := false;
  v_dedup boolean := false;
  v_new_count integer;
  v_action text := 'LOGGED';
  v_window integer := greatest(1, least(coalesce(p_dedup_window_seconds, 5), 30));
  v_now timestamptz := now();
begin
  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    return jsonb_build_object(
      'accepted', false,
      'action', 'IGNORED',
      'incidentCount', 0
    );
  end if;

  if v_attempt.status <> 'IN_PROGRESS' then
    return jsonb_build_object(
      'accepted', false,
      'action', 'NOT_IN_PROGRESS',
      'incidentCount', v_attempt.tab_switch_incident_count,
      'attemptStatus', v_attempt.status,
      'malpracticeStatus', v_attempt.malpractice_status
    );
  end if;

  select * into v_test
  from public.admission_met_tests
  where id = v_attempt.met_test_id
    and institution_id = v_attempt.institution_id;

  v_is_switch_event :=
    (p_event_type in ('TAB_HIDDEN', 'WINDOW_BLUR') and coalesce(v_test.monitor_tab_switch, true))
    or (p_event_type = 'FULLSCREEN_EXIT' and coalesce(v_test.monitor_fullscreen, false));

  if not v_is_switch_event then
    insert into public.admission_met_monitoring_events (
      institution_id, attempt_id, event_type, occurred_at, incident_number, deduplicated
    ) values (
      v_attempt.institution_id, v_attempt.id, p_event_type, v_now, null, false
    );
    return jsonb_build_object(
      'accepted', true,
      'action', 'LOGGED',
      'incidentCount', v_attempt.tab_switch_incident_count,
      'attemptStatus', v_attempt.status,
      'malpracticeStatus', v_attempt.malpractice_status
    );
  end if;

  -- Deduplicate correlated visibility/blur/fullscreen events within window
  if v_attempt.last_tab_switch_incident_at is not null
     and v_now < v_attempt.last_tab_switch_incident_at + make_interval(secs => v_window)
  then
    v_dedup := true;
    insert into public.admission_met_monitoring_events (
      institution_id, attempt_id, event_type, occurred_at, incident_number, deduplicated
    ) values (
      v_attempt.institution_id,
      v_attempt.id,
      p_event_type,
      v_now,
      v_attempt.tab_switch_incident_count,
      true
    );
    return jsonb_build_object(
      'accepted', true,
      'action', 'DEDUPLICATED',
      'incidentCount', v_attempt.tab_switch_incident_count,
      'attemptStatus', v_attempt.status,
      'malpracticeStatus', v_attempt.malpractice_status
    );
  end if;

  v_new_count := v_attempt.tab_switch_incident_count + 1;

  insert into public.admission_met_monitoring_events (
    institution_id, attempt_id, event_type, occurred_at, incident_number, deduplicated
  ) values (
    v_attempt.institution_id, v_attempt.id, p_event_type, v_now, v_new_count, false
  );

  if v_new_count = 1 then
    v_action := 'WARNING';
    update public.admission_met_attempts
    set tab_switch_incident_count = v_new_count,
        last_tab_switch_incident_at = v_now
    where id = v_attempt.id;

    return jsonb_build_object(
      'accepted', true,
      'action', v_action,
      'incidentCount', v_new_count,
      'attemptStatus', v_attempt.status,
      'malpracticeStatus', v_attempt.malpractice_status
    );
  elsif v_new_count = 2 then
    v_action := 'FINAL_WARNING';
    update public.admission_met_attempts
    set tab_switch_incident_count = v_new_count,
        last_tab_switch_incident_at = v_now
    where id = v_attempt.id;

    return jsonb_build_object(
      'accepted', true,
      'action', v_action,
      'incidentCount', v_new_count,
      'attemptStatus', v_attempt.status,
      'malpracticeStatus', v_attempt.malpractice_status
    );
  else
    -- 3rd confirmed incident: preserve saved answers, auto-submit, and force administrative review.
    v_action := 'AUTO_SUBMITTED';
    update public.admission_met_attempts
    set tab_switch_incident_count = v_new_count,
        last_tab_switch_incident_at = v_now,
        malpractice_status = 'FLAGGED_AUTO_SUBMITTED',
        auto_submitted = true
    where id = v_attempt.id;

    -- Run canonical server-side grading/submission so saved answers are preserved.
    perform public.admissions_met_submit_attempt(p_token_hash, true);

    -- Force PENDING_REVIEW regardless of objective-only grading so administrative review is mandatory.
    perform set_config('issm.assessment_correction', 'allow', true);
    update public.admission_met_attempts
    set status = 'PENDING_REVIEW',
        malpractice_status = 'FLAGGED_AUTO_SUBMITTED',
        auto_submitted = true,
        submitted_at = coalesce(submitted_at, v_now)
    where id = v_attempt.id;
    perform set_config('issm.assessment_correction', '', true);

    return jsonb_build_object(
      'accepted', true,
      'action', v_action,
      'incidentCount', v_new_count,
      'attemptStatus', 'PENDING_REVIEW',
      'malpracticeStatus', 'FLAGGED_AUTO_SUBMITTED'
    );
  end if;
end;
$$;

revoke all on function public.admissions_met_record_tab_incident(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.admissions_met_record_tab_incident(text, text, integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- Malpractice administrative review RPC (authenticated authorized evaluators)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_met_review_malpractice(
  p_attempt_id uuid,
  p_decision text,
  p_remarks text
)
returns public.admission_met_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_met_attempts%rowtype;
  v_after public.admission_met_attempts%rowtype;
  v_remarks text := btrim(coalesce(p_remarks, ''));
begin
  if auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;
  if not (
    public.is_admissions_assessment_evaluator()
    or public.is_admissions_portfolio_admin()
  ) then
    raise exception 'ADMISSIONS_FORBIDDEN: not authorized to review malpractice';
  end if;

  if p_decision not in ('CLEARED', 'CONFIRMED_MALPRACTICE') then
    raise exception 'ADMISSIONS_VALIDATION: decision must be CLEARED or CONFIRMED_MALPRACTICE';
  end if;
  if length(v_remarks) < 10 or length(v_remarks) > 1000 then
    raise exception 'ADMISSIONS_VALIDATION: review remarks must be between 10 and 1000 characters';
  end if;

  select * into v_before
  from public.admission_met_attempts
  where id = p_attempt_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: MET attempt was not found';
  end if;

  if v_before.malpractice_status = 'NONE' then
    raise exception 'ADMISSIONS_VALIDATION: attempt is not flagged for malpractice review';
  end if;

  perform set_config('issm.assessment_correction', 'allow', true);
  update public.admission_met_attempts
  set malpractice_status = p_decision,
      malpractice_reviewed_by = auth.uid(),
      malpractice_reviewed_at = now(),
      malpractice_review_remarks = v_remarks,
      status = case
        when p_decision = 'CLEARED'
             and status = 'PENDING_REVIEW'
             and score is not null
             and result in ('PASS', 'FAIL')
          then 'SUBMITTED'
        when p_decision = 'CONFIRMED_MALPRACTICE'
          then 'SUBMITTED'
        else status
      end,
      result = case
        when p_decision = 'CONFIRMED_MALPRACTICE' then 'FAIL'
        else result
      end
  where id = p_attempt_id
    and institution_id = v_inst
  returning * into v_after;
  perform set_config('issm.assessment_correction', '', true);

  perform public.admissions_crm_write_required_audit(
    'MET_MALPRACTICE_REVIEWED',
    'ADMISSION_MET_ATTEMPT',
    v_after.id,
    jsonb_build_object(
      'malpractice_status', v_before.malpractice_status,
      'status', v_before.status,
      'result', v_before.result
    ),
    jsonb_build_object(
      'malpractice_status', v_after.malpractice_status,
      'status', v_after.status,
      'result', v_after.result,
      'review_remarks', v_remarks
    )
  );

  return v_after;
end;
$$;

revoke all on function public.admissions_met_review_malpractice(uuid, text, text)
  from public, anon;
grant execute on function public.admissions_met_review_malpractice(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Overdue MET attempt reconciliation RPC (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_met_reconcile_overdue_attempts(
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_in_progress_count integer := 0;
  v_scheduled_count integer := 0;
  v_batch integer := greatest(1, least(coalesce(p_limit, 200), 1000));
begin
  -- 1. Reconcile overdue IN_PROGRESS attempts past deadline + 15s grace
  for v_row in
    select a.id, a.token_hash, coalesce(t.auto_submit_on_timeout, true) as auto_submit_on_timeout
    from public.admission_met_attempts a
    join public.admission_met_tests t on t.id = a.met_test_id
    where a.status = 'IN_PROGRESS'
      and a.deadline_at is not null
      and a.deadline_at < now() - interval '15 seconds'
    order by a.deadline_at asc
    limit v_batch
    for update of a skip locked
  loop
    if v_row.auto_submit_on_timeout then
      perform public.admissions_met_submit_attempt(v_row.token_hash, true);
    else
      update public.admission_met_attempts
      set status = 'EXPIRED',
          auto_submitted = false
      where id = v_row.id
        and status = 'IN_PROGRESS';
    end if;
    v_in_progress_count := v_in_progress_count + 1;
  end loop;

  -- 2. Reconcile overdue SCHEDULED attempts past token_expires_at or available_until
  for v_row in
    select a.id
    from public.admission_met_attempts a
    where a.status = 'SCHEDULED'
      and (
        a.token_expires_at < now()
        or (a.available_until is not null and a.available_until < now())
      )
    order by a.token_expires_at asc
    limit v_batch
    for update of a skip locked
  loop
    update public.admission_met_attempts
    set status = 'EXPIRED'
    where id = v_row.id
      and status = 'SCHEDULED';
    v_scheduled_count := v_scheduled_count + 1;
  end loop;

  return jsonb_build_object(
    'reconciled_in_progress', v_in_progress_count,
    'reconciled_scheduled', v_scheduled_count,
    'reconciled_at', now()
  );
end;
$$;

revoke all on function public.admissions_met_reconcile_overdue_attempts(integer)
  from public, anon, authenticated;
grant execute on function public.admissions_met_reconcile_overdue_attempts(integer)
  to service_role;

-- ---------------------------------------------------------------------------
-- Update R1 enforcement trigger: unreviewed or confirmed malpractice attempts
-- CANNOT satisfy admission progression.
-- ---------------------------------------------------------------------------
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

  if exists (
    select 1
    from public.admission_met_attempts a
    where a.application_id = new.application_id
      and a.institution_id = new.institution_id
      and a.malpractice_status in ('FLAGGED_AUTO_SUBMITTED', 'UNDER_REVIEW')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: unreviewed MET malpractice attempt must be reviewed before R1 progression';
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
        and a.malpractice_status not in ('FLAGGED_AUTO_SUBMITTED', 'UNDER_REVIEW', 'CONFIRMED_MALPRACTICE')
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
    if v_attempt.malpractice_status in ('FLAGGED_AUTO_SUBMITTED', 'UNDER_REVIEW', 'CONFIRMED_MALPRACTICE') then
      raise exception 'ADMISSIONS_VALIDATION: malpractice-flagged MET attempt cannot satisfy R1 progression';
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
    if not public.admission_required_assessments_satisfied(new.institution_id, new.application_id) then
      raise exception 'ADMISSIONS_VALIDATION: required programme assessments are not all passed';
    end if;
    new.met_attempt_id := null;
    new.reason := null;
    new.evidence_score := v_assessment.score;
    new.evidence_max_score := v_assessment.max_marks;
    new.evidence_percentage := null;
    new.evidence_result := 'PASS';
    new.evidence_submitted_at := v_assessment.evaluated_at;
    return new;
  end if;

  raise exception 'ADMISSIONS_VALIDATION: unsupported R1 basis';
end;
$$;

revoke all on function public.admission_r1_decisions_enforce()
  from public, anon, authenticated;
