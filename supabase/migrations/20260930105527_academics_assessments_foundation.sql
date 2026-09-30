-- ISSM College OS
-- Academics Assessments Phase A: academic_assessments foundation + RLS + controlled RPCs
-- Additive only. Does NOT create Marks, Assessment UI, or Admissions/Placement/Attendance changes.
-- Does NOT modify public.faculty_has_assignment().
-- Apply after Academics masters, enrolments/assignments, and academic admin helpers.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
create table public.academic_assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  title text not null,
  assessment_type text not null,
  status text not null default 'DRAFT',
  starts_at timestamptz not null,
  ends_at timestamptz,
  maximum_marks numeric(8, 2) not null,
  instructions text,
  cancellation_reason text,
  student_visible_at timestamptz,
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_assessments_type_check check (
    assessment_type in (
      'INTERNAL_TEST',
      'ASSIGNMENT',
      'QUIZ',
      'PRACTICAL',
      'PROJECT',
      'MODEL_EXAM',
      'SEMESTER_EXAM'
    )
  ),
  constraint academic_assessments_status_check check (
    status in ('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED')
  ),
  constraint academic_assessments_title_nonempty_check check (
    char_length(btrim(title)) > 0
  ),
  constraint academic_assessments_maximum_marks_positive_check check (
    maximum_marks > 0
  ),
  constraint academic_assessments_maximum_marks_limit_check check (
    maximum_marks <= 1000
  ),
  constraint academic_assessments_maximum_marks_scale_check check (
    maximum_marks = round(maximum_marks, 2)
  ),
  constraint academic_assessments_schedule_check check (
    ends_at is null or ends_at >= starts_at
  ),
  constraint academic_assessments_cancellation_reason_check check (
    (
      status = 'CANCELLED'
      and cancellation_reason is not null
      and char_length(btrim(cancellation_reason)) > 0
    )
    or (
      status <> 'CANCELLED'
      and cancellation_reason is null
    )
  ),
  constraint academic_assessments_draft_visibility_check check (
    status <> 'DRAFT' or student_visible_at is null
  ),
  constraint academic_assessments_scheduled_visibility_check check (
    status not in ('SCHEDULED', 'COMPLETED')
    or student_visible_at is not null
  )
);

comment on table public.academic_assessments is
  'Academics Assessment header. Academic scope is immutable after create. No Marks columns. Mutations via controlled RPCs only.';
comment on column public.academic_assessments.student_visible_at is
  'Stamped once on first DRAFT -> SCHEDULED (COALESCE with now()). Never cleared. Null means never scheduled (DRAFT or DRAFT->CANCELLED); students must not see those rows.';
comment on column public.academic_assessments.status is
  'Persisted lifecycle only: DRAFT, SCHEDULED, COMPLETED, CANCELLED. Derived UI states are non-persisted.';

create unique index academic_assessments_active_duplicate_uidx
  on public.academic_assessments (
    institution_id,
    programme_id,
    batch_id,
    semester_id,
    section_id,
    subject_id,
    assessment_type,
    starts_at
  )
  where status <> 'CANCELLED';

create index academic_assessments_institution_status_idx
  on public.academic_assessments (institution_id, status);
create index academic_assessments_scope_idx
  on public.academic_assessments (programme_id, batch_id, semester_id, section_id);
create index academic_assessments_subject_idx
  on public.academic_assessments (subject_id);
create index academic_assessments_starts_at_idx
  on public.academic_assessments (institution_id, starts_at);
create index academic_assessments_student_visible_idx
  on public.academic_assessments (institution_id, section_id, status, student_visible_at)
  where student_visible_at is not null;
create index academic_assessments_faculty_report_idx
  on public.academic_assessments (institution_id, subject_id, status, starts_at);

create trigger academic_assessments_set_updated_at
before update on public.academic_assessments
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Hierarchy + immutability triggers
-- ---------------------------------------------------------------------------
create or replace function public.assert_academic_assessment_hierarchy()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  programme_institution uuid;
  batch_row public.batches%rowtype;
  semester_row public.semesters%rowtype;
  section_row public.sections%rowtype;
  subject_row public.subjects%rowtype;
begin
  select institution_id into programme_institution
  from public.programmes
  where id = new.programme_id;
  if programme_institution is distinct from new.institution_id then
    raise exception 'ASSESSMENT_PROGRAMME_INSTITUTION_MISMATCH' using errcode = 'P0001';
  end if;

  select * into batch_row from public.batches where id = new.batch_id;
  if batch_row.id is null then
    raise exception 'ASSESSMENT_BATCH_NOT_FOUND' using errcode = 'P0001';
  end if;
  if batch_row.institution_id is distinct from new.institution_id
     or batch_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSESSMENT_BATCH_MISMATCH' using errcode = 'P0001';
  end if;

  select * into semester_row from public.semesters where id = new.semester_id;
  if semester_row.id is null then
    raise exception 'ASSESSMENT_SEMESTER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if semester_row.institution_id is distinct from new.institution_id
     or semester_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSESSMENT_SEMESTER_MISMATCH' using errcode = 'P0001';
  end if;

  select * into section_row from public.sections where id = new.section_id;
  if section_row.id is null then
    raise exception 'ASSESSMENT_SECTION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if section_row.institution_id is distinct from new.institution_id
     or section_row.batch_id is distinct from new.batch_id
     or section_row.semester_id is distinct from new.semester_id then
    raise exception 'ASSESSMENT_SECTION_MISMATCH' using errcode = 'P0001';
  end if;

  select * into subject_row from public.subjects where id = new.subject_id;
  if subject_row.id is null then
    raise exception 'ASSESSMENT_SUBJECT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if subject_row.institution_id is distinct from new.institution_id
     or subject_row.programme_id is distinct from new.programme_id then
    raise exception 'ASSESSMENT_SUBJECT_MISMATCH' using errcode = 'P0001';
  end if;
  if subject_row.semester_id is not null
     and subject_row.semester_id is distinct from new.semester_id then
    raise exception 'ASSESSMENT_SUBJECT_SEMESTER_MISMATCH' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger academic_assessments_hierarchy
before insert or update on public.academic_assessments
for each row execute function public.assert_academic_assessment_hierarchy();

create or replace function public.academic_assessments_protect_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.institution_id is distinct from old.institution_id
     or new.programme_id is distinct from old.programme_id
     or new.batch_id is distinct from old.batch_id
     or new.semester_id is distinct from old.semester_id
     or new.section_id is distinct from old.section_id
     or new.subject_id is distinct from old.subject_id then
    raise exception 'ASSESSMENT_SCOPE_IMMUTABLE' using errcode = 'P0001';
  end if;

  if old.student_visible_at is not null
     and new.student_visible_at is distinct from old.student_visible_at then
    raise exception 'ASSESSMENT_STUDENT_VISIBLE_AT_IMMUTABLE' using errcode = 'P0001';
  end if;

  if old.status in ('COMPLETED', 'CANCELLED') and new.status is distinct from old.status then
    raise exception 'ASSESSMENT_TERMINAL_STATUS' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.academic_assessments_protect_immutable() is
  'Blocks academic-scope mutation, clearing/changing student_visible_at once set, and leaving COMPLETED/CANCELLED.';

create trigger academic_assessments_protect_immutable
before update on public.academic_assessments
for each row execute function public.academic_assessments_protect_immutable();

-- ---------------------------------------------------------------------------
-- Assessment-specific Faculty helper (does NOT replace faculty_has_assignment)
-- ---------------------------------------------------------------------------
create or replace function public.faculty_has_subject_assignment_for_date(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_on_date is not null
    and p_subject_id is not null
    and public.current_app_user_is_active()
    and exists (
      select 1
      from public.faculty_assignments a
      join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      where a.faculty_profile_id = public.current_faculty_profile_id()
        and a.status = 'ACTIVE'
        and fp.status = 'ACTIVE'
        and a.institution_id = public.current_app_user_institution_id()
        and a.programme_id = p_programme_id
        and a.batch_id = p_batch_id
        and a.semester_id = p_semester_id
        and a.section_id = p_section_id
        and a.subject_id = p_subject_id
        and a.effective_from <= p_on_date
        and (a.effective_to is null or a.effective_to >= p_on_date)
    );
$$;

comment on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date) is
  'Assessment Faculty auth: ACTIVE user + ACTIVE faculty profile + ACTIVE assignment matching full academic scope and subject, with effective_from/effective_to inclusive (null effective_to = open-ended). Separate from faculty_has_assignment().';

revoke all on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon;
grant execute on function public.faculty_has_subject_assignment_for_date(uuid, uuid, uuid, uuid, uuid, date)
  to authenticated;

create or replace function public.academic_assessment_civil_date(
  p_institution_id uuid,
  p_at timestamptz
)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_at is null then null
    else (
      timezone(
        coalesce(
          (select nullif(btrim(i.timezone), '') from public.institutions i where i.id = p_institution_id),
          'UTC'
        ),
        p_at
      )
    )::date
  end;
$$;

revoke all on function public.academic_assessment_civil_date(uuid, timestamptz)
  from public, anon;
grant execute on function public.academic_assessment_civil_date(uuid, timestamptz)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Actor / audit helpers
-- ---------------------------------------------------------------------------
create or replace function public.academic_assessment_actor_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    when public.is_faculty_coordinator() then 'FACULTY_COORDINATOR'
    when public.current_faculty_profile_id() is not null then 'FACULTY'
    else null
  end;
$$;

revoke all on function public.academic_assessment_actor_role() from public, anon, authenticated;

create or replace function public.academic_assessment_write_required_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := public.academic_assessment_actor_role();
  if v_role is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    'ACADEMIC_ASSESSMENT',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_assessment_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.academic_assessment_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Same-transaction Assessment audit insert. EXECUTE revoked from authenticated.';

create or replace function public.academic_assessment_require_mutate_auth(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date,
  p_allow_faculty boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_app_user_institution_id() is null then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  if public.is_academic_admin() then
    return;
  end if;

  if public.is_faculty_coordinator()
     and public.coordinator_has_scope(p_programme_id, p_batch_id, p_semester_id, p_section_id) then
    return;
  end if;

  if p_allow_faculty
     and public.faculty_has_subject_assignment_for_date(
       p_programme_id,
       p_batch_id,
       p_semester_id,
       p_section_id,
       p_subject_id,
       p_on_date
     ) then
    return;
  end if;

  raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
end;
$$;

revoke all on function public.academic_assessment_require_mutate_auth(uuid, uuid, uuid, uuid, uuid, date, boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Write RPCs
-- ---------------------------------------------------------------------------
create or replace function public.create_academic_assessment(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_title text,
  p_assessment_type text,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_maximum_marks numeric default null,
  p_instructions text default null
)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_title text;
  v_instructions text;
  v_on_date date;
  v_row public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  v_title := nullif(btrim(coalesce(p_title, '')), '');
  v_instructions := nullif(btrim(coalesce(p_instructions, '')), '');

  if v_inst is null
     or p_programme_id is null
     or p_batch_id is null
     or p_semester_id is null
     or p_section_id is null
     or p_subject_id is null
     or v_title is null
     or p_assessment_type is null
     or p_starts_at is null
     or p_maximum_marks is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  if p_ends_at is not null and p_ends_at < p_starts_at then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_maximum_marks <= 0 or p_maximum_marks > 1000 or p_maximum_marks <> round(p_maximum_marks, 2) then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_assessment_type not in (
    'INTERNAL_TEST', 'ASSIGNMENT', 'QUIZ', 'PRACTICAL', 'PROJECT', 'MODEL_EXAM', 'SEMESTER_EXAM'
  ) then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  v_on_date := public.academic_assessment_civil_date(v_inst, p_starts_at);
  perform public.academic_assessment_require_mutate_auth(
    p_programme_id, p_batch_id, p_semester_id, p_section_id, p_subject_id, v_on_date, true
  );

  insert into public.academic_assessments (
    institution_id,
    programme_id,
    batch_id,
    semester_id,
    section_id,
    subject_id,
    title,
    assessment_type,
    status,
    starts_at,
    ends_at,
    maximum_marks,
    instructions,
    cancellation_reason,
    student_visible_at,
    created_by,
    updated_by
  ) values (
    v_inst,
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id,
    p_subject_id,
    v_title,
    p_assessment_type,
    'DRAFT',
    p_starts_at,
    p_ends_at,
    p_maximum_marks,
    v_instructions,
    null,
    null,
    auth.uid(),
    auth.uid()
  )
  returning * into v_row;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_CREATE',
    v_row.id,
    null,
    to_jsonb(v_row),
    null
  );

  return v_row;
end;
$$;

create or replace function public.update_academic_assessment_draft(
  p_id uuid,
  p_title text,
  p_assessment_type text,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_maximum_marks numeric default null,
  p_instructions text default null
)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_title text;
  v_instructions text;
  v_on_date date;
  v_before public.academic_assessments%rowtype;
  v_after public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  v_title := nullif(btrim(coalesce(p_title, '')), '');
  v_instructions := nullif(btrim(coalesce(p_instructions, '')), '');

  if v_inst is null or p_id is null or v_title is null or p_assessment_type is null
     or p_starts_at is null or p_maximum_marks is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_ends_at is not null and p_ends_at < p_starts_at then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_maximum_marks <= 0 or p_maximum_marks > 1000 or p_maximum_marks <> round(p_maximum_marks, 2) then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_assessment_type not in (
    'INTERNAL_TEST', 'ASSIGNMENT', 'QUIZ', 'PRACTICAL', 'PROJECT', 'MODEL_EXAM', 'SEMESTER_EXAM'
  ) then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_assessments
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'ASSESSMENT_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  v_on_date := public.academic_assessment_civil_date(v_inst, p_starts_at);
  perform public.academic_assessment_require_mutate_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date,
    true
  );

  update public.academic_assessments
  set
    title = v_title,
    assessment_type = p_assessment_type,
    starts_at = p_starts_at,
    ends_at = p_ends_at,
    maximum_marks = p_maximum_marks,
    instructions = v_instructions,
    updated_by = auth.uid()
  where id = v_before.id
  returning * into v_after;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_UPDATE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.schedule_academic_assessment(p_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_on_date date;
  v_before public.academic_assessments%rowtype;
  v_after public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_assessments
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'ASSESSMENT_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  v_on_date := public.academic_assessment_civil_date(v_inst, v_before.starts_at);
  perform public.academic_assessment_require_mutate_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date,
    true
  );

  update public.academic_assessments
  set
    status = 'SCHEDULED',
    student_visible_at = coalesce(student_visible_at, now()),
    updated_by = auth.uid()
  where id = v_before.id
  returning * into v_after;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_SCHEDULE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.reschedule_academic_assessment(
  p_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null
)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_on_date date;
  v_before public.academic_assessments%rowtype;
  v_after public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null or p_starts_at is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;
  if p_ends_at is not null and p_ends_at < p_starts_at then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_assessments
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'SCHEDULED' then
    raise exception 'ASSESSMENT_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  -- Faculty authorization uses the NEW proposed Assessment date.
  v_on_date := public.academic_assessment_civil_date(v_inst, p_starts_at);
  perform public.academic_assessment_require_mutate_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date,
    true
  );

  update public.academic_assessments
  set
    starts_at = p_starts_at,
    ends_at = p_ends_at,
    updated_by = auth.uid()
  where id = v_before.id
  returning * into v_after;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_RESCHEDULE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.complete_academic_assessment(p_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_on_date date;
  v_before public.academic_assessments%rowtype;
  v_after public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_id is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_assessments
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'SCHEDULED' then
    raise exception 'ASSESSMENT_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  v_on_date := public.academic_assessment_civil_date(v_inst, v_before.starts_at);
  perform public.academic_assessment_require_mutate_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date,
    true
  );

  update public.academic_assessments
  set
    status = 'COMPLETED',
    updated_by = auth.uid()
  where id = v_before.id
  returning * into v_after;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_COMPLETE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

create or replace function public.cancel_academic_assessment(
  p_id uuid,
  p_cancellation_reason text
)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_reason text;
  v_before public.academic_assessments%rowtype;
  v_after public.academic_assessments%rowtype;
begin
  v_inst := public.current_app_user_institution_id();
  v_reason := nullif(btrim(coalesce(p_cancellation_reason, '')), '');

  if v_inst is null or p_id is null or v_reason is null then
    raise exception 'ASSESSMENT_VALIDATION' using errcode = 'P0001';
  end if;

  -- Faculty and Students are not allowed to cancel.
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not (
    public.is_academic_admin()
    or public.is_faculty_coordinator()
  ) then
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_before
  from public.academic_assessments
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status not in ('DRAFT', 'SCHEDULED') then
    raise exception 'ASSESSMENT_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  if public.is_academic_admin() then
    null;
  elsif public.is_faculty_coordinator()
     and public.coordinator_has_scope(
       v_before.programme_id,
       v_before.batch_id,
       v_before.semester_id,
       v_before.section_id
     ) then
    null;
  else
    raise exception 'ASSESSMENT_FORBIDDEN' using errcode = 'P0001';
  end if;

  -- student_visible_at intentionally unchanged (null for never-scheduled DRAFT).
  update public.academic_assessments
  set
    status = 'CANCELLED',
    cancellation_reason = v_reason,
    updated_by = auth.uid()
  where id = v_before.id
  returning * into v_after;

  perform public.academic_assessment_write_required_audit(
    'ASSESSMENT_CANCEL',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    v_reason
  );

  return v_after;
end;
$$;

revoke all on function public.create_academic_assessment(uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz, numeric, text)
  from public, anon;
revoke all on function public.update_academic_assessment_draft(uuid, text, text, timestamptz, timestamptz, numeric, text)
  from public, anon;
revoke all on function public.schedule_academic_assessment(uuid)
  from public, anon;
revoke all on function public.reschedule_academic_assessment(uuid, timestamptz, timestamptz)
  from public, anon;
revoke all on function public.complete_academic_assessment(uuid)
  from public, anon;
revoke all on function public.cancel_academic_assessment(uuid, text)
  from public, anon;

grant execute on function public.create_academic_assessment(uuid, uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz, numeric, text)
  to authenticated;
grant execute on function public.update_academic_assessment_draft(uuid, text, text, timestamptz, timestamptz, numeric, text)
  to authenticated;
grant execute on function public.schedule_academic_assessment(uuid)
  to authenticated;
grant execute on function public.reschedule_academic_assessment(uuid, timestamptz, timestamptz)
  to authenticated;
grant execute on function public.complete_academic_assessment(uuid)
  to authenticated;
grant execute on function public.cancel_academic_assessment(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges (least privilege; no DELETE / direct writes)
-- ---------------------------------------------------------------------------
revoke all on table public.academic_assessments from public, anon, authenticated;
grant select on table public.academic_assessments to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.academic_assessments enable row level security;
alter table public.academic_assessments force row level security;

create policy academic_assessments_select_admin
on public.academic_assessments
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_assessments_select_coordinator
on public.academic_assessments
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
);

create policy academic_assessments_select_faculty
on public.academic_assessments
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_subject_assignment_for_date(
    programme_id,
    batch_id,
    semester_id,
    section_id,
    subject_id,
    public.academic_assessment_civil_date(institution_id, starts_at)
  )
);

create policy academic_assessments_select_student
on public.academic_assessments
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and student_visible_at is not null
  and status in ('SCHEDULED', 'COMPLETED', 'CANCELLED')
  and exists (
    select 1
    from public.student_profiles sp
    join public.student_academic_enrolments e
      on e.student_profile_id = sp.id
    where sp.id = public.current_student_profile_id()
      and sp.status = 'ACTIVE'
      and e.status = 'ACTIVE'
      and e.institution_id = academic_assessments.institution_id
      and e.programme_id = academic_assessments.programme_id
      and e.batch_id = academic_assessments.batch_id
      and e.semester_id = academic_assessments.semester_id
      and e.section_id = academic_assessments.section_id
  )
);
