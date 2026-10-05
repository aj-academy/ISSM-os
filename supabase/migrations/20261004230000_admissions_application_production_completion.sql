-- Admissions Application Intake & Orchestration — production completion
-- Additive / non-destructive. FORCE RLS. No anon grants on privileged tables.

-- ---------------------------------------------------------------------------
-- 1. Stable offering business code for external integrations
-- ---------------------------------------------------------------------------
alter table public.admission_program_offerings
  add column if not exists code text;

comment on column public.admission_program_offerings.code is
  'Stable institution-scoped business code for external integrations (not display name).';

update public.admission_program_offerings o
set code = upper(btrim(coalesce(p.code, 'OFF'))) || '-' || substr(replace(o.id::text, '-', ''), 1, 8)
from public.programmes p
where o.programme_id = p.id
  and (o.code is null or btrim(o.code) = '');

alter table public.admission_program_offerings
  drop constraint if exists admission_program_offerings_code_not_blank;

alter table public.admission_program_offerings
  add constraint admission_program_offerings_code_not_blank
  check (code is null or length(btrim(code)) > 0);

create unique index if not exists admission_program_offerings_inst_code_uidx
  on public.admission_program_offerings (institution_id, lower(btrim(code)))
  where code is not null and btrim(code) <> '';

-- ---------------------------------------------------------------------------
-- 2. Expand application intake receipt outcomes for failure inbox
-- ---------------------------------------------------------------------------
alter table public.admission_application_intake_receipts
  drop constraint if exists admission_application_intake_receipts_result_check;

alter table public.admission_application_intake_receipts
  add constraint admission_application_intake_receipts_result_check check (
    result in (
      'RECEIVED',
      'CREATED',
      'EXISTING_APPLICATION',
      'NEEDS_REVIEW',
      'INVALID',
      'DUPLICATE',
      'FAILED_MAPPING',
      'AMBIGUOUS',
      'PROCESSED',
      'RETRYING'
    )
  );

alter table public.admission_application_intake_receipts
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid references public.users (id) on delete set null,
  add column if not exists resolution_notes text;

create index if not exists admission_application_intake_receipts_open_idx
  on public.admission_application_intake_receipts (institution_id, result, created_at desc)
  where result in ('INVALID', 'FAILED_MAPPING', 'AMBIGUOUS', 'NEEDS_REVIEW', 'RECEIVED');

drop policy if exists admission_application_intake_receipts_update on public.admission_application_intake_receipts;
create policy admission_application_intake_receipts_update
  on public.admission_application_intake_receipts for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant update on table public.admission_application_intake_receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 3. External programme/offering code maps (admin-managed)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_external_code_maps (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  integration_id uuid references public.admission_integrations (id) on delete cascade,
  map_type text not null,
  external_code text not null,
  programme_id uuid references public.programmes (id) on delete cascade,
  offering_id uuid references public.admission_program_offerings (id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  constraint admission_external_code_maps_type_check check (
    map_type in ('PROGRAMME', 'OFFERING')
  ),
  constraint admission_external_code_maps_target_check check (
    (map_type = 'PROGRAMME' and programme_id is not null and offering_id is null)
    or (map_type = 'OFFERING' and offering_id is not null)
  ),
  constraint admission_external_code_maps_code_not_blank check (length(btrim(external_code)) > 0)
);

create unique index if not exists admission_external_code_maps_uidx
  on public.admission_external_code_maps (
    institution_id,
    coalesce(integration_id, '00000000-0000-0000-0000-000000000000'::uuid),
    map_type,
    lower(btrim(external_code))
  )
  where active;

create trigger admission_external_code_maps_set_updated_at
before update on public.admission_external_code_maps
for each row execute function public.set_updated_at();

alter table public.admission_external_code_maps enable row level security;
alter table public.admission_external_code_maps force row level security;
revoke all on table public.admission_external_code_maps from public, anon;

create policy admission_external_code_maps_staff_all
  on public.admission_external_code_maps for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update, delete on table public.admission_external_code_maps to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Form FILE_UPLOAD question type
-- ---------------------------------------------------------------------------
alter table public.admission_form_questions
  drop constraint if exists admission_form_questions_type_check;

alter table public.admission_form_questions
  add constraint admission_form_questions_type_check check (
    question_type in (
      'SHORT_TEXT',
      'LONG_TEXT',
      'EMAIL',
      'PHONE',
      'NUMBER',
      'DATE',
      'DROPDOWN',
      'RADIO',
      'CHECKBOX',
      'MULTI_SELECT',
      'DECLARATION',
      'FILE_UPLOAD'
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Application bulk import batches (history)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_application_import_batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  file_name text not null,
  file_format text not null,
  uploaded_by uuid references public.users (id) on delete set null,
  total_rows int not null default 0,
  created_count int not null default 0,
  existing_count int not null default 0,
  needs_review_count int not null default 0,
  invalid_count int not null default 0,
  status text not null default 'COMPLETED',
  result_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint admission_application_import_batches_format_check check (
    file_format in ('CSV', 'XLSX')
  ),
  constraint admission_application_import_batches_status_check check (
    status in ('PROCESSING', 'COMPLETED', 'FAILED')
  )
);

create index if not exists admission_application_import_batches_inst_idx
  on public.admission_application_import_batches (institution_id, created_at desc);

alter table public.admission_application_import_batches enable row level security;
alter table public.admission_application_import_batches force row level security;
revoke all on table public.admission_application_import_batches from public, anon;

create policy admission_application_import_batches_staff_all
  on public.admission_application_import_batches for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

grant select, insert, update on table public.admission_application_import_batches to authenticated;

-- ---------------------------------------------------------------------------
-- 6. MET runner — attempts, answers, secure tokens
-- ---------------------------------------------------------------------------
create unique index if not exists admission_met_tests_id_institution_uidx
  on public.admission_met_tests (id, institution_id);

create table if not exists public.admission_met_attempts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  met_test_id uuid not null references public.admission_met_tests (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  applicant_id uuid not null references public.admission_applicants (id) on delete restrict,
  attempt_number int not null default 1,
  status text not null default 'SCHEDULED',
  token_hash text not null,
  token_expires_at timestamptz not null,
  available_from timestamptz,
  available_until timestamptz,
  started_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  score numeric(10,2),
  max_score numeric(10,2),
  percentage numeric(6,2),
  result text,
  auto_submitted boolean not null default false,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_met_attempts_status_check check (
    status in ('SCHEDULED', 'IN_PROGRESS', 'SUBMITTED', 'EXPIRED', 'CANCELLED', 'PENDING_REVIEW')
  ),
  constraint admission_met_attempts_result_check check (
    result is null or result in ('PASS', 'FAIL')
  ),
  constraint admission_met_attempts_attempt_check check (attempt_number between 1 and 20),
  constraint admission_met_attempts_app_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_met_attempts_applicant_institution_fkey
    foreign key (applicant_id, institution_id)
    references public.admission_applicants (id, institution_id)
    on delete restrict,
  constraint admission_met_attempts_test_institution_fkey
    foreign key (met_test_id, institution_id)
    references public.admission_met_tests (id, institution_id)
    on delete restrict
);

create unique index if not exists admission_met_attempts_token_uidx
  on public.admission_met_attempts (token_hash);

create unique index if not exists admission_met_attempts_app_test_number_uidx
  on public.admission_met_attempts (application_id, met_test_id, attempt_number);

create index if not exists admission_met_attempts_inst_status_idx
  on public.admission_met_attempts (institution_id, status, created_at desc);

create index if not exists admission_met_attempts_application_idx
  on public.admission_met_attempts (application_id, created_at desc);

create unique index if not exists admission_met_attempts_id_institution_uidx
  on public.admission_met_attempts (id, institution_id);

create trigger admission_met_attempts_set_updated_at
before update on public.admission_met_attempts
for each row execute function public.set_updated_at();

create table if not exists public.admission_met_attempt_answers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attempt_id uuid not null references public.admission_met_attempts (id) on delete cascade,
  question_id uuid not null references public.admission_met_questions (id) on delete restrict,
  answer jsonb not null default '[]'::jsonb,
  marks_awarded numeric(10,2),
  is_correct boolean,
  updated_at timestamptz not null default now(),
  constraint admission_met_attempt_answers_unique unique (attempt_id, question_id),
  constraint admission_met_attempt_answers_attempt_institution_fkey
    foreign key (attempt_id, institution_id)
    references public.admission_met_attempts (id, institution_id)
    on delete cascade
);

create index if not exists admission_met_attempt_answers_attempt_idx
  on public.admission_met_attempt_answers (attempt_id);

alter table public.admission_met_attempts enable row level security;
alter table public.admission_met_attempts force row level security;
alter table public.admission_met_attempt_answers enable row level security;
alter table public.admission_met_attempt_answers force row level security;
revoke all on table public.admission_met_attempts from public, anon;
revoke all on table public.admission_met_attempt_answers from public, anon;

create policy admission_met_attempts_staff_select
  on public.admission_met_attempts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_met_attempts_staff_write
  on public.admission_met_attempts for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

create policy admission_met_attempt_answers_staff_select
  on public.admission_met_attempt_answers for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select, insert, update on table public.admission_met_attempts to authenticated;
grant select on table public.admission_met_attempt_answers to authenticated;

-- Restrict SHORT_TEXT for production auto-scoring path (allowed in bank but marks as pending review)
comment on column public.admission_met_questions.question_type is
  'SINGLE_CHOICE/MULTIPLE_CHOICE/NUMBER are auto-scored. SHORT_TEXT requires PENDING_REVIEW.';

-- ---------------------------------------------------------------------------
-- 7. Server-side MET start / autosave / submit RPCs (service_role)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_met_start_attempt(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_now timestamptz := now();
  v_deadline timestamptz;
begin
  if p_token_hash is null or length(btrim(p_token_hash)) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: missing token';
  end if;

  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.token_expires_at < v_now then
    update public.admission_met_attempts
    set status = 'EXPIRED', updated_at = v_now
    where id = v_attempt.id and status in ('SCHEDULED', 'IN_PROGRESS');
    raise exception 'ADMISSIONS_VALIDATION: token expired';
  end if;

  if v_attempt.status in ('SUBMITTED', 'EXPIRED', 'CANCELLED') then
    raise exception 'ADMISSIONS_VALIDATION: attempt not startable';
  end if;

  if v_attempt.available_from is not null and v_attempt.available_from > v_now then
    raise exception 'ADMISSIONS_VALIDATION: not yet available';
  end if;

  if v_attempt.available_until is not null and v_attempt.available_until < v_now then
    update public.admission_met_attempts
    set status = 'EXPIRED', updated_at = v_now
    where id = v_attempt.id;
    raise exception 'ADMISSIONS_VALIDATION: availability ended';
  end if;

  select * into v_test from public.admission_met_tests where id = v_attempt.met_test_id;

  if v_attempt.status = 'SCHEDULED' then
    v_deadline := v_now + make_interval(mins => v_test.duration_minutes);
    if v_attempt.available_until is not null and v_deadline > v_attempt.available_until then
      v_deadline := v_attempt.available_until;
    end if;
    update public.admission_met_attempts
    set status = 'IN_PROGRESS',
        started_at = v_now,
        deadline_at = v_deadline,
        updated_at = v_now
    where id = v_attempt.id
    returning * into v_attempt;
  elsif v_attempt.status = 'IN_PROGRESS' and v_attempt.deadline_at is not null and v_attempt.deadline_at < v_now then
    update public.admission_met_attempts
    set status = 'EXPIRED', updated_at = v_now, auto_submitted = true
    where id = v_attempt.id;
    raise exception 'ADMISSIONS_VALIDATION: time expired';
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'institution_id', v_attempt.institution_id,
    'met_test_id', v_attempt.met_test_id,
    'application_id', v_attempt.application_id,
    'status', v_attempt.status,
    'started_at', v_attempt.started_at,
    'deadline_at', v_attempt.deadline_at,
    'duration_minutes', v_test.duration_minutes,
    'title', v_test.title,
    'description', v_test.description
  );
end;
$$;

revoke all on function public.admissions_met_start_attempt(text) from public, anon, authenticated;
grant execute on function public.admissions_met_start_attempt(text) to service_role;

create or replace function public.admissions_met_save_answer(
  p_token_hash text,
  p_question_id uuid,
  p_answer jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_now timestamptz := now();
begin
  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.status is distinct from 'IN_PROGRESS' then
    raise exception 'ADMISSIONS_VALIDATION: attempt not in progress';
  end if;

  if v_attempt.deadline_at is not null and v_attempt.deadline_at < v_now then
    update public.admission_met_attempts
    set status = 'EXPIRED', updated_at = v_now, auto_submitted = true
    where id = v_attempt.id;
    raise exception 'ADMISSIONS_VALIDATION: time expired';
  end if;

  if not exists (
    select 1 from public.admission_met_questions q
    where q.id = p_question_id and q.test_id = v_attempt.met_test_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: invalid question';
  end if;

  insert into public.admission_met_attempt_answers as a (
    institution_id, attempt_id, question_id, answer, updated_at
  ) values (
    v_attempt.institution_id, v_attempt.id, p_question_id, coalesce(p_answer, '[]'::jsonb), v_now
  )
  on conflict (attempt_id, question_id) do update
  set answer = excluded.answer,
      updated_at = v_now;

  return jsonb_build_object('ok', true, 'deadline_at', v_attempt.deadline_at);
end;
$$;

revoke all on function public.admissions_met_save_answer(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admissions_met_save_answer(text, uuid, jsonb) to service_role;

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
  v_now timestamptz := now();
begin
  select * into v_attempt
  from public.admission_met_attempts
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.status = 'SUBMITTED' then
    return jsonb_build_object(
      'attempt_id', v_attempt.id,
      'status', v_attempt.status,
      'score', v_attempt.score,
      'percentage', v_attempt.percentage,
      'result', v_attempt.result
    );
  end if;

  if v_attempt.status not in ('IN_PROGRESS', 'SCHEDULED', 'EXPIRED') then
    raise exception 'ADMISSIONS_VALIDATION: cannot submit';
  end if;

  select * into v_test from public.admission_met_tests where id = v_attempt.met_test_id;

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

    if v_q.question_type = 'SHORT_TEXT' then
      v_needs_review := true;
      v_awarded := null;
      v_correct := null;
    elsif v_ans is null then
      v_awarded := 0;
      v_correct := false;
    elsif v_q.question_type = 'SINGLE_CHOICE' then
      v_correct := (v_ans = v_q.correct_answer);
      v_awarded := case when v_correct then v_q.marks else -abs(coalesce(v_q.negative_marks, 0)) end;
    elsif v_q.question_type = 'MULTIPLE_CHOICE' then
      v_correct := (v_ans = v_q.correct_answer);
      v_awarded := case when v_correct then v_q.marks else -abs(coalesce(v_q.negative_marks, 0)) end;
    elsif v_q.question_type = 'NUMBER' then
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
      auto_submitted = coalesce(p_auto, false) or v_attempt.status = 'EXPIRED',
      updated_at = v_now
  where id = v_attempt.id
  returning * into v_attempt;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'status', v_attempt.status,
    'score', v_attempt.score,
    'max_score', v_attempt.max_score,
    'percentage', v_attempt.percentage,
    'result', v_attempt.result,
    'auto_submitted', v_attempt.auto_submitted
  );
end;
$$;

revoke all on function public.admissions_met_submit_attempt(text, boolean) from public, anon, authenticated;
grant execute on function public.admissions_met_submit_attempt(text, boolean) to service_role;
