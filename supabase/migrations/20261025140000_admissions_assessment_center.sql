-- Version 20261025140000. 20261025120000 belongs to R1 required-assessment enforcement.
-- Assessment Center extensions on the existing MET bank.
-- Does not create a second assessment, attempt, or email system.
-- HTML client scores are stored as unverified and cannot become PASS here.

alter table public.admission_met_tests
  add column if not exists delivery_mode text not null default 'NATIVE',
  add column if not exists html_source text,
  add column if not exists instructions text,
  add column if not exists camera_required boolean not null default false,
  add column if not exists monitor_tab_switch boolean not null default true,
  add column if not exists monitor_fullscreen boolean not null default false,
  add column if not exists content_version integer not null default 1;

alter table public.admission_met_tests
  drop constraint if exists admission_met_tests_delivery_check;
alter table public.admission_met_tests
  add constraint admission_met_tests_delivery_check check (delivery_mode in ('NATIVE', 'HTML'));

alter table public.admission_met_tests
  drop constraint if exists admission_met_tests_html_len_check;
alter table public.admission_met_tests
  add constraint admission_met_tests_html_len_check check (
    html_source is null or char_length(html_source) <= 400000
  );

alter table public.admission_met_questions
  add column if not exists is_required boolean not null default true;

alter table public.admission_met_attempts
  add column if not exists client_reported_score numeric(10,2),
  add column if not exists client_reported_max numeric(10,2),
  add column if not exists score_verification text not null default 'SERVER',
  add column if not exists submission_payload jsonb,
  add column if not exists acknowledgment_queued_at timestamptz;

alter table public.admission_met_attempts
  drop constraint if exists admission_met_attempts_score_verification_check;
alter table public.admission_met_attempts
  add constraint admission_met_attempts_score_verification_check check (
    score_verification in ('SERVER', 'PENDING_REVIEW', 'UNVERIFIED')
  );

update public.admission_met_attempts
set score_verification = 'PENDING_REVIEW'
where status = 'PENDING_REVIEW'
  and score_verification = 'SERVER';

create table if not exists public.admission_met_monitoring_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attempt_id uuid not null references public.admission_met_attempts (id) on delete cascade,
  event_type text not null,
  occurred_at timestamptz not null default now(),
  constraint admission_met_monitoring_events_type_check check (
    event_type in (
      'CAMERA_GRANTED',
      'CAMERA_DENIED',
      'CAMERA_DISCONNECTED',
      'TAB_HIDDEN',
      'WINDOW_BLUR',
      'FULLSCREEN_EXIT',
      'CONNECTION_LOST',
      'ATTEMPT_RESUMED'
    )
  )
);

create index if not exists admission_met_monitoring_events_attempt_idx
  on public.admission_met_monitoring_events (institution_id, attempt_id, occurred_at desc);

alter table public.admission_met_monitoring_events enable row level security;
alter table public.admission_met_monitoring_events force row level security;
revoke all on table public.admission_met_monitoring_events from public, anon, authenticated;

create policy admission_met_monitoring_events_staff_select
  on public.admission_met_monitoring_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.admission_met_monitoring_events to authenticated;

comment on table public.admission_met_monitoring_events is
  'Browser monitoring signals for a MET attempt. Events are evidence only and do not set a result. No video or audio is stored.';

-- Native submit: short answers with an exact key are graded; descriptive answers stay in review.
-- HTML tests never receive an official PASS from this function.
create or replace function public.admissions_met_submit_attempt(
  p_token_hash text,
  p_auto boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_q record;
  v_ans jsonb;
  v_score numeric(10,2) := 0;
  v_max numeric(10,2) := 0;
  v_pct numeric(6,2);
  v_result text;
  v_needs_review boolean := false;
  v_correct boolean;
  v_awarded numeric(10,2);
  v_expected text;
  v_given text;
  v_now timestamptz := now();
begin
  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.status in ('SUBMITTED', 'PENDING_REVIEW') then
    return jsonb_build_object(
      'attempt_id', v_attempt.id,
      'status', v_attempt.status,
      'score', null,
      'percentage', null,
      'result', null
    );
  end if;

  if v_attempt.status not in ('IN_PROGRESS', 'SCHEDULED', 'EXPIRED') then
    raise exception 'ADMISSIONS_VALIDATION: cannot submit';
  end if;

  select * into v_test from public.admission_met_tests where id = v_attempt.met_test_id;

  if v_test.delivery_mode = 'HTML' then
    update public.admission_met_attempts
    set status = 'PENDING_REVIEW',
        submitted_at = coalesce(submitted_at, v_now),
        score = null,
        max_score = null,
        percentage = null,
        result = null,
        score_verification = 'UNVERIFIED',
        auto_submitted = coalesce(p_auto, false) or v_attempt.status = 'EXPIRED',
        updated_at = v_now
    where id = v_attempt.id
    returning * into v_attempt;

    return jsonb_build_object(
      'attempt_id', v_attempt.id,
      'status', v_attempt.status,
      'score', null,
      'result', null,
      'auto_submitted', v_attempt.auto_submitted
    );
  end if;

  for v_q in
    select * from public.admission_met_questions
    where test_id = v_attempt.met_test_id
    order by sort_order, created_at
  loop
    v_max := v_max + coalesce(v_q.marks, 0);
    select answer into v_ans
    from public.admission_met_attempt_answers
    where attempt_id = v_attempt.id and question_id = v_q.id;

    v_correct := false;
    v_awarded := 0;

    if v_q.question_type = 'SHORT_TEXT' and v_q.difficulty = 'SHORT_ANSWER'
       and jsonb_typeof(v_q.correct_answer) = 'array'
       and jsonb_array_length(v_q.correct_answer) = 1 then
      v_expected := lower(btrim(v_q.correct_answer->>0));
      v_given := lower(btrim(coalesce(v_ans->>0, '')));
      if v_given = '' then
        v_correct := false;
        v_awarded := 0;
      else
        v_correct := v_given = v_expected;
        v_awarded := case when v_correct then v_q.marks else -abs(coalesce(v_q.negative_marks, 0)) end;
      end if;
    elsif v_q.question_type = 'SHORT_TEXT' then
      if coalesce(v_q.is_required, true) = false and (v_ans is null or v_ans = '[]'::jsonb or btrim(coalesce(v_ans->>0, '')) = '') then
        v_awarded := 0;
        v_correct := null;
      else
        v_needs_review := true;
        v_awarded := null;
        v_correct := null;
      end if;
    elsif v_ans is null then
      v_awarded := 0;
      v_correct := false;
    elsif v_q.question_type in ('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'NUMBER') then
      v_correct := (v_ans = v_q.correct_answer);
      v_awarded := case when v_correct then v_q.marks else -abs(coalesce(v_q.negative_marks, 0)) end;
    end if;

    if v_awarded is not null then
      v_score := v_score + v_awarded;
    end if;

    insert into public.admission_met_attempt_answers as a (
      institution_id, attempt_id, question_id, answer, marks_awarded, is_correct, updated_at
    ) values (
      v_attempt.institution_id, v_attempt.id, v_q.id, coalesce(v_ans, '[]'::jsonb), v_awarded, v_correct, v_now
    )
    on conflict (attempt_id, question_id) do update
    set marks_awarded = excluded.marks_awarded,
        is_correct = excluded.is_correct,
        updated_at = v_now;
  end loop;

  if v_score < 0 then v_score := 0; end if;
  v_pct := case when v_max > 0 then round((v_score / v_max) * 100.0, 2) else 0 end;
  v_result := case when v_pct >= v_test.pass_mark then 'PASS' else 'FAIL' end;

  update public.admission_met_attempts
  set status = case when v_needs_review then 'PENDING_REVIEW' else 'SUBMITTED' end,
      submitted_at = v_now,
      score = case when v_needs_review then null else v_score end,
      max_score = v_max,
      percentage = case when v_needs_review then null else v_pct end,
      result = case when v_needs_review then null else v_result end,
      score_verification = case when v_needs_review then 'PENDING_REVIEW' else 'SERVER' end,
      auto_submitted = coalesce(p_auto, false) or v_attempt.status = 'EXPIRED',
      updated_at = v_now
  where id = v_attempt.id
  returning * into v_attempt;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'status', v_attempt.status,
    'score', null,
    'max_score', null,
    'percentage', null,
    'result', null,
    'auto_submitted', v_attempt.auto_submitted
  );
end;
$$;

revoke all on function public.admissions_met_submit_attempt(text, boolean) from public, anon, authenticated;
grant execute on function public.admissions_met_submit_attempt(text, boolean) to service_role;

create or replace function public.admissions_met_submit_html_attempt(
  p_token_hash text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_now timestamptz := now();
  v_score numeric(10,2);
  v_max numeric(10,2);
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'ADMISSIONS_VALIDATION: payload';
  end if;

  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.status in ('SUBMITTED', 'PENDING_REVIEW') then
    return jsonb_build_object(
      'attempt_id', v_attempt.id,
      'status', v_attempt.status,
      'duplicate', true
    );
  end if;

  if v_attempt.status not in ('IN_PROGRESS', 'EXPIRED') then
    raise exception 'ADMISSIONS_VALIDATION: cannot submit';
  end if;

  if v_attempt.deadline_at is not null
     and v_now > v_attempt.deadline_at + interval '60 seconds'
     and v_attempt.status <> 'EXPIRED' then
    raise exception 'ADMISSIONS_VALIDATION: time expired';
  end if;

  select * into v_test from public.admission_met_tests where id = v_attempt.met_test_id;
  if v_test.delivery_mode <> 'HTML' then
    raise exception 'ADMISSIONS_VALIDATION: not html';
  end if;

  begin
    v_score := nullif(p_payload->>'score', '')::numeric;
  exception when others then
    v_score := null;
  end;
  begin
    v_max := nullif(p_payload->>'maxMarks', '')::numeric;
  exception when others then
    v_max := null;
  end;
  if v_score is not null and (v_score < 0 or v_score > 1000000) then v_score := null; end if;
  if v_max is not null and (v_max < 0 or v_max > 1000000) then v_max := null; end if;

  update public.admission_met_attempts
  set status = 'PENDING_REVIEW',
      submitted_at = v_now,
      score = null,
      max_score = null,
      percentage = null,
      result = null,
      score_verification = 'UNVERIFIED',
      client_reported_score = v_score,
      client_reported_max = v_max,
      submission_payload = p_payload,
      auto_submitted = v_attempt.status = 'EXPIRED',
      updated_at = v_now
  where id = v_attempt.id
  returning * into v_attempt;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'status', v_attempt.status,
    'result', null,
    'duplicate', false
  );
end;
$$;

revoke all on function public.admissions_met_submit_html_attempt(text, jsonb) from public, anon, authenticated;
grant execute on function public.admissions_met_submit_html_attempt(text, jsonb) to service_role;
