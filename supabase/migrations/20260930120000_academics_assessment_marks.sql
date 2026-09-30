-- ISSM College OS
-- Academics Marks Phase 1: academic_assessment_marks + workflow metadata + RLS + RPCs
-- Additive only. Does NOT create Marks UI, pass/fail, weightage, GPA/CGPA.
-- Does NOT modify public.faculty_has_assignment().
-- Assessment lifecycle statuses remain DRAFT/SCHEDULED/COMPLETED/CANCELLED.
-- Apply after 20260930105527_academics_assessments_foundation.sql. Do NOT apply to DEV in this PR.

-- ---------------------------------------------------------------------------
-- Assessment Marks workflow metadata (nullable until first draft)
-- ---------------------------------------------------------------------------
alter table public.academic_assessments
  add column if not exists marks_status text,
  add column if not exists marks_started_at timestamptz,
  add column if not exists marks_submitted_at timestamptz,
  add column if not exists marks_submitted_by uuid references public.users (id) on delete restrict,
  add column if not exists marks_locked_at timestamptz,
  add column if not exists marks_locked_by uuid references public.users (id) on delete restrict,
  add column if not exists results_published_at timestamptz,
  add column if not exists results_published_by uuid references public.users (id) on delete restrict;

alter table public.academic_assessments
  drop constraint if exists academic_assessments_marks_status_check;

alter table public.academic_assessments
  add constraint academic_assessments_marks_status_check check (
    marks_status is null
    or marks_status in ('DRAFT', 'SUBMITTED', 'LOCKED')
  );

alter table public.academic_assessments
  drop constraint if exists academic_assessments_marks_workflow_check;

alter table public.academic_assessments
  add constraint academic_assessments_marks_workflow_check check (
    (
      marks_status is null
      and marks_started_at is null
      and marks_submitted_at is null
      and marks_submitted_by is null
      and marks_locked_at is null
      and marks_locked_by is null
      and results_published_at is null
      and results_published_by is null
    )
    or (
      marks_status = 'DRAFT'
      and marks_started_at is not null
      and marks_submitted_at is null
      and marks_submitted_by is null
      and marks_locked_at is null
      and marks_locked_by is null
      and results_published_at is null
      and results_published_by is null
    )
    or (
      marks_status = 'SUBMITTED'
      and marks_started_at is not null
      and marks_submitted_at is not null
      and marks_submitted_by is not null
      and marks_locked_at is null
      and marks_locked_by is null
      and results_published_at is null
      and results_published_by is null
    )
    or (
      marks_status = 'LOCKED'
      and marks_started_at is not null
      and marks_submitted_at is not null
      and marks_submitted_by is not null
      and marks_locked_at is not null
      and marks_locked_by is not null
      and (
        (results_published_at is null and results_published_by is null)
        or (results_published_at is not null and results_published_by is not null)
      )
    )
  );

comment on column public.academic_assessments.marks_status is
  'Marks workflow: NULL (never started), DRAFT, SUBMITTED, LOCKED. Independent of assessment.status.';
comment on column public.academic_assessments.results_published_at is
  'When LOCKED marks became visible to students. Cleared on correction approval. Does not change assessment.status.';

-- Composite unique target for Marks/correction FKs (id already PK; pair needed for institution binding)
create unique index if not exists academic_assessments_id_institution_uidx
  on public.academic_assessments (id, institution_id);

-- ---------------------------------------------------------------------------
-- academic_assessment_marks
-- ---------------------------------------------------------------------------
create table public.academic_assessment_marks (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  assessment_id uuid not null,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  entry_status text not null default 'NOT_EVALUATED',
  marks_obtained numeric(8, 2),
  remarks text,
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_assessment_marks_entry_status_check check (
    entry_status in ('PRESENT', 'ABSENT', 'WITHHELD', 'NOT_EVALUATED')
  ),
  constraint academic_assessment_marks_value_status_check check (
    (
      entry_status = 'PRESENT'
      and marks_obtained is not null
      and marks_obtained >= 0
      and marks_obtained = round(marks_obtained, 2)
    )
    or (
      entry_status in ('ABSENT', 'WITHHELD', 'NOT_EVALUATED')
      and marks_obtained is null
    )
  ),
  constraint academic_assessment_marks_remarks_len_check check (
    remarks is null
    or (char_length(btrim(remarks)) > 0 and char_length(remarks) <= 2000)
  ),
  constraint academic_assessment_marks_assessment_institution_fkey
    foreign key (assessment_id, institution_id)
    references public.academic_assessments (id, institution_id)
    on delete restrict
);

create unique index academic_assessment_marks_assessment_student_uidx
  on public.academic_assessment_marks (assessment_id, student_profile_id);

create index academic_assessment_marks_assessment_idx
  on public.academic_assessment_marks (assessment_id);

create index academic_assessment_marks_student_idx
  on public.academic_assessment_marks (student_profile_id);

create index academic_assessment_marks_institution_idx
  on public.academic_assessment_marks (institution_id);

create index academic_assessment_marks_entry_status_idx
  on public.academic_assessment_marks (assessment_id, entry_status);

create index academic_assessment_marks_student_assessment_idx
  on public.academic_assessment_marks (student_profile_id, assessment_id);

create trigger academic_assessment_marks_set_updated_at
before update on public.academic_assessment_marks
for each row execute function public.set_updated_at();

comment on table public.academic_assessment_marks is
  'Per-student Marks rows for a COMPLETED Assessment. Roster materialized on first draft save. No DELETE. maximum_marks owned by academic_assessments.';

-- Validate marks_obtained against assessment.maximum_marks (cross-table)
create or replace function public.academic_assessment_marks_enforce_maximum()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max numeric(8, 2);
begin
  select a.maximum_marks
    into v_max
  from public.academic_assessments a
  where a.id = new.assessment_id
    and a.institution_id = new.institution_id;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if new.entry_status = 'PRESENT' then
    if new.marks_obtained is null then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
    if new.marks_obtained < 0 or new.marks_obtained > v_max then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
    if new.marks_obtained <> round(new.marks_obtained, 2) then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
  elsif new.marks_obtained is not null then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.academic_assessment_marks_enforce_maximum()
  from public, anon, authenticated;

create trigger academic_assessment_marks_enforce_maximum_trg
before insert or update of entry_status, marks_obtained, assessment_id, institution_id
on public.academic_assessment_marks
for each row execute function public.academic_assessment_marks_enforce_maximum();

-- ---------------------------------------------------------------------------
-- Correction requests
-- ---------------------------------------------------------------------------
create table public.academic_assessment_mark_correction_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  assessment_id uuid not null references public.academic_assessments (id) on delete restrict,
  requested_by uuid not null references public.users (id) on delete restrict,
  reason text not null,
  status text not null default 'PENDING',
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_assessment_mark_correction_status_check
    check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  constraint academic_assessment_mark_correction_reason_len_check
    check (char_length(btrim(reason)) >= 3 and char_length(reason) <= 2000),
  constraint academic_assessment_mark_correction_review_fields_check
    check (
      (status = 'PENDING' and reviewed_by is null and reviewed_at is null)
      or (
        status in ('APPROVED', 'REJECTED')
        and reviewed_by is not null
        and reviewed_at is not null
      )
    ),
  constraint academic_assessment_mark_correction_assessment_institution_fkey
    foreign key (assessment_id, institution_id)
    references public.academic_assessments (id, institution_id)
    on delete restrict
);

create unique index academic_assessment_mark_correction_pending_uidx
  on public.academic_assessment_mark_correction_requests (assessment_id)
  where status = 'PENDING';

create index academic_assessment_mark_correction_assessment_idx
  on public.academic_assessment_mark_correction_requests (assessment_id, status);

create index academic_assessment_mark_correction_institution_idx
  on public.academic_assessment_mark_correction_requests (institution_id, status, created_at desc);

create trigger academic_assessment_mark_correction_set_updated_at
before update on public.academic_assessment_mark_correction_requests
for each row execute function public.set_updated_at();

comment on table public.academic_assessment_mark_correction_requests is
  'Marks correction requests. Approval unlocks whole Assessment Marks workflow LOCKED -> DRAFT and clears published results.';

-- ---------------------------------------------------------------------------
-- Marks audit helper
-- ---------------------------------------------------------------------------
create or replace function public.academic_marks_write_required_audit(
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
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    v_role,
    p_action,
    'ACADEMIC_ASSESSMENT_MARK',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.academic_marks_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.academic_marks_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Same-transaction Marks audit insert. EXECUTE revoked from authenticated.';

-- ---------------------------------------------------------------------------
-- Auth helpers for Marks transitions
-- ---------------------------------------------------------------------------
create or replace function public.academic_marks_require_edit_auth(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Faculty allowed (draft save / submit)
  perform public.academic_assessment_require_mutate_auth(
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id,
    p_subject_id,
    p_on_date,
    true
  );
end;
$$;

revoke all on function public.academic_marks_require_edit_auth(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon, authenticated;

create or replace function public.academic_marks_require_lock_or_review_auth(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_subject_id uuid,
  p_on_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Faculty NOT allowed (lock / correction review)
  perform public.academic_assessment_require_mutate_auth(
    p_programme_id,
    p_batch_id,
    p_semester_id,
    p_section_id,
    p_subject_id,
    p_on_date,
    false
  );
end;
$$;

revoke all on function public.academic_marks_require_lock_or_review_auth(uuid, uuid, uuid, uuid, uuid, date)
  from public, anon, authenticated;

create or replace function public.academic_marks_require_publish_auth()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_app_user_institution_id() is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.academic_marks_require_publish_auth()
  from public, anon, authenticated;

create or replace function public.academic_marks_lock_completed_assessment(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_assessments;
begin
  if v_inst is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  select *
    into v_row
  from public.academic_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;

  if not found then
    raise exception 'MARKS_ASSESSMENT_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_row.status <> 'COMPLETED' then
    raise exception 'MARKS_ASSESSMENT_NOT_COMPLETED' using errcode = 'P0001';
  end if;

  return v_row;
end;
$$;

revoke all on function public.academic_marks_lock_completed_assessment(uuid)
  from public, anon, authenticated;

create or replace function public.academic_marks_materialize_roster(
  p_assessment public.academic_assessments,
  p_actor uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.academic_assessment_marks (
    institution_id,
    assessment_id,
    student_profile_id,
    entry_status,
    marks_obtained,
    remarks,
    created_by,
    updated_by
  )
  select
    p_assessment.institution_id,
    p_assessment.id,
    sp.id,
    'NOT_EVALUATED',
    null,
    null,
    p_actor,
    p_actor
  from public.student_profiles sp
  join public.student_academic_enrolments e
    on e.student_profile_id = sp.id
  where sp.status = 'ACTIVE'
    and e.status = 'ACTIVE'
    and e.institution_id = p_assessment.institution_id
    and e.programme_id = p_assessment.programme_id
    and e.batch_id = p_assessment.batch_id
    and e.semester_id = p_assessment.semester_id
    and e.section_id = p_assessment.section_id;

  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'MARKS_EMPTY_ROSTER' using errcode = 'P0001';
  end if;

  return v_count;
end;
$$;

revoke all on function public.academic_marks_materialize_roster(public.academic_assessments, uuid)
  from public, anon, authenticated;

create or replace function public.academic_marks_validate_entry_payload(
  p_entry_status text,
  p_marks_obtained numeric,
  p_maximum_marks numeric,
  p_remarks text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_entry_status is null
     or p_entry_status not in ('PRESENT', 'ABSENT', 'WITHHELD', 'NOT_EVALUATED') then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  if p_remarks is not null then
    if char_length(btrim(p_remarks)) = 0 or char_length(p_remarks) > 2000 then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
  end if;

  if p_entry_status = 'PRESENT' then
    if p_marks_obtained is null then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
    if p_marks_obtained < 0 or p_marks_obtained > p_maximum_marks then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
    if p_marks_obtained <> round(p_marks_obtained, 2) then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;
  elsif p_marks_obtained is not null then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.academic_marks_validate_entry_payload(text, numeric, numeric, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- save_academic_assessment_marks_draft
-- ---------------------------------------------------------------------------
create or replace function public.save_academic_assessment_marks_draft(
  p_assessment_id uuid,
  p_entries jsonb
)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before public.academic_assessments;
  v_after public.academic_assessments;
  v_actor uuid := auth.uid();
  v_on_date date;
  v_entry jsonb;
  v_student_id uuid;
  v_status text;
  v_marks numeric(8, 2);
  v_remarks text;
  v_updated integer;
begin
  if v_actor is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  v_before := public.academic_marks_lock_completed_assessment(p_assessment_id);
  v_on_date := public.academic_assessment_civil_date(v_before.institution_id, v_before.starts_at);

  perform public.academic_marks_require_edit_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date
  );

  if v_before.marks_status is not null and v_before.marks_status <> 'DRAFT' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  if v_before.marks_status is null then
    perform public.academic_marks_materialize_roster(v_before, v_actor);

    update public.academic_assessments
    set
      marks_status = 'DRAFT',
      marks_started_at = now(),
      updated_by = v_actor,
      updated_at = now()
    where id = v_before.id
      and institution_id = v_before.institution_id;
  end if;

  for v_entry in
    select value from jsonb_array_elements(p_entries)
  loop
    begin
      v_student_id := nullif(v_entry ->> 'student_profile_id', '')::uuid;
    exception
      when others then
        raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end;

    if v_student_id is null then
      raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end if;

    v_status := nullif(btrim(coalesce(v_entry ->> 'entry_status', '')), '');
    begin
      v_marks := nullif(v_entry ->> 'marks_obtained', '')::numeric;
    exception
      when others then
        raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
    end;
    v_remarks := nullif(btrim(coalesce(v_entry ->> 'remarks', '')), '');

    perform public.academic_marks_validate_entry_payload(
      v_status,
      v_marks,
      v_before.maximum_marks,
      v_remarks
    );

    update public.academic_assessment_marks m
    set
      entry_status = v_status,
      marks_obtained = v_marks,
      remarks = v_remarks,
      updated_by = v_actor,
      updated_at = now()
    where m.assessment_id = v_before.id
      and m.institution_id = v_before.institution_id
      and m.student_profile_id = v_student_id;

    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'MARKS_STUDENT_NOT_IN_ROSTER' using errcode = 'P0001';
    end if;
  end loop;

  select * into v_after
  from public.academic_assessments
  where id = v_before.id;

  perform public.academic_marks_write_required_audit(
    'MARKS_DRAFT_SAVE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- submit_academic_assessment_marks
-- ---------------------------------------------------------------------------
create or replace function public.submit_academic_assessment_marks(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before public.academic_assessments;
  v_after public.academic_assessments;
  v_actor uuid := auth.uid();
  v_on_date date;
  v_unevaluated integer;
  v_total integer;
begin
  if v_actor is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  v_before := public.academic_marks_lock_completed_assessment(p_assessment_id);
  v_on_date := public.academic_assessment_civil_date(v_before.institution_id, v_before.starts_at);

  perform public.academic_marks_require_edit_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date
  );

  if v_before.marks_status is distinct from 'DRAFT' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  select count(*)::integer, count(*) filter (where entry_status = 'NOT_EVALUATED')::integer
    into v_total, v_unevaluated
  from public.academic_assessment_marks
  where assessment_id = v_before.id
    and institution_id = v_before.institution_id;

  if v_total = 0 then
    raise exception 'MARKS_EMPTY_ROSTER' using errcode = 'P0001';
  end if;

  if v_unevaluated > 0 then
    raise exception 'MARKS_NOT_FULLY_EVALUATED' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.academic_assessment_marks m
    where m.assessment_id = v_before.id
      and m.institution_id = v_before.institution_id
      and m.entry_status not in ('PRESENT', 'ABSENT', 'WITHHELD')
  ) then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.academic_assessment_marks m
    where m.assessment_id = v_before.id
      and m.institution_id = v_before.institution_id
      and m.entry_status = 'PRESENT'
      and (
        m.marks_obtained is null
        or m.marks_obtained < 0
        or m.marks_obtained > v_before.maximum_marks
        or m.marks_obtained <> round(m.marks_obtained, 2)
      )
  ) then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  update public.academic_assessments
  set
    marks_status = 'SUBMITTED',
    marks_submitted_at = now(),
    marks_submitted_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_before.institution_id
  returning * into v_after;

  perform public.academic_marks_write_required_audit(
    'MARKS_SUBMIT',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- lock_academic_assessment_marks
-- ---------------------------------------------------------------------------
create or replace function public.lock_academic_assessment_marks(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before public.academic_assessments;
  v_after public.academic_assessments;
  v_actor uuid := auth.uid();
  v_on_date date;
begin
  if v_actor is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  v_before := public.academic_marks_lock_completed_assessment(p_assessment_id);
  v_on_date := public.academic_assessment_civil_date(v_before.institution_id, v_before.starts_at);

  perform public.academic_marks_require_lock_or_review_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date
  );

  if v_before.marks_status is distinct from 'SUBMITTED' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  update public.academic_assessments
  set
    marks_status = 'LOCKED',
    marks_locked_at = now(),
    marks_locked_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_before.institution_id
  returning * into v_after;

  perform public.academic_marks_write_required_audit(
    'MARKS_LOCK',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- publish_academic_assessment_results
-- ---------------------------------------------------------------------------
create or replace function public.publish_academic_assessment_results(p_assessment_id uuid)
returns public.academic_assessments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before public.academic_assessments;
  v_after public.academic_assessments;
  v_actor uuid := auth.uid();
  v_count integer;
begin
  perform public.academic_marks_require_publish_auth();

  v_before := public.academic_marks_lock_completed_assessment(p_assessment_id);

  if v_before.marks_status is distinct from 'LOCKED' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  select count(*)::integer into v_count
  from public.academic_assessment_marks
  where assessment_id = v_before.id
    and institution_id = v_before.institution_id;

  if v_count = 0 then
    raise exception 'MARKS_EMPTY_ROSTER' using errcode = 'P0001';
  end if;

  -- Idempotent when already published
  if v_before.results_published_at is not null then
    return v_before;
  end if;

  update public.academic_assessments
  set
    results_published_at = now(),
    results_published_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_before.institution_id
  returning * into v_after;

  perform public.academic_marks_write_required_audit(
    'MARKS_PUBLISH',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    null
  );

  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- request_academic_assessment_marks_correction
-- ---------------------------------------------------------------------------
create or replace function public.request_academic_assessment_marks_correction(
  p_assessment_id uuid,
  p_reason text
)
returns public.academic_assessment_mark_correction_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assessment public.academic_assessments;
  v_actor uuid := auth.uid();
  v_on_date date;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_request public.academic_assessment_mark_correction_requests;
begin
  if v_actor is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 2000 then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  v_assessment := public.academic_marks_lock_completed_assessment(p_assessment_id);
  v_on_date := public.academic_assessment_civil_date(v_assessment.institution_id, v_assessment.starts_at);

  perform public.academic_marks_require_edit_auth(
    v_assessment.programme_id,
    v_assessment.batch_id,
    v_assessment.semester_id,
    v_assessment.section_id,
    v_assessment.subject_id,
    v_on_date
  );

  if v_assessment.marks_status is distinct from 'LOCKED' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.academic_assessment_mark_correction_requests r
    where r.assessment_id = v_assessment.id
      and r.status = 'PENDING'
  ) then
    raise exception 'MARKS_CORRECTION_PENDING' using errcode = 'P0001';
  end if;

  insert into public.academic_assessment_mark_correction_requests (
    institution_id,
    assessment_id,
    requested_by,
    reason,
    status
  ) values (
    v_assessment.institution_id,
    v_assessment.id,
    v_actor,
    v_reason,
    'PENDING'
  )
  returning * into v_request;

  perform public.academic_marks_write_required_audit(
    'MARKS_CORRECTION_REQUEST',
    v_assessment.id,
    to_jsonb(v_assessment),
    to_jsonb(v_request),
    v_reason
  );

  return v_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- review_academic_assessment_marks_correction
-- ---------------------------------------------------------------------------
create or replace function public.review_academic_assessment_marks_correction(
  p_request_id uuid,
  p_decision text,
  p_review_note text default null
)
returns public.academic_assessment_mark_correction_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.academic_assessment_mark_correction_requests;
  v_before public.academic_assessments;
  v_after public.academic_assessments;
  v_actor uuid := auth.uid();
  v_on_date date;
  v_decision text := upper(nullif(btrim(coalesce(p_decision, '')), ''));
  v_note text := nullif(btrim(coalesce(p_review_note, '')), '');
begin
  if v_actor is null then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_decision is null or v_decision not in ('APPROVE', 'REJECT') then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'MARKS_VALIDATION' using errcode = 'P0001';
  end if;

  select *
    into v_request
  from public.academic_assessment_mark_correction_requests r
  where r.id = p_request_id
    and r.institution_id = public.current_app_user_institution_id()
  for update;

  if not found then
    raise exception 'MARKS_CORRECTION_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_request.status <> 'PENDING' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  -- Self-review prevention (Admin may still review own request)
  if v_request.requested_by = v_actor and not public.is_academic_admin() then
    raise exception 'MARKS_FORBIDDEN' using errcode = 'P0001';
  end if;

  v_before := public.academic_marks_lock_completed_assessment(v_request.assessment_id);
  v_on_date := public.academic_assessment_civil_date(v_before.institution_id, v_before.starts_at);

  perform public.academic_marks_require_lock_or_review_auth(
    v_before.programme_id,
    v_before.batch_id,
    v_before.semester_id,
    v_before.section_id,
    v_before.subject_id,
    v_on_date
  );

  if v_before.marks_status is distinct from 'LOCKED' then
    raise exception 'MARKS_INVALID_TRANSITION' using errcode = 'P0001';
  end if;

  if v_decision = 'REJECT' then
    update public.academic_assessment_mark_correction_requests
    set
      status = 'REJECTED',
      reviewed_by = v_actor,
      reviewed_at = now(),
      review_note = v_note,
      updated_at = now()
    where id = v_request.id
    returning * into v_request;

    perform public.academic_marks_write_required_audit(
      'MARKS_CORRECTION_REJECT',
      v_before.id,
      to_jsonb(v_before),
      to_jsonb(v_request),
      v_note
    );

    return v_request;
  end if;

  -- APPROVE: unlock whole marks workflow; clear publication; retain mark rows
  update public.academic_assessments
  set
    marks_status = 'DRAFT',
    marks_submitted_at = null,
    marks_submitted_by = null,
    marks_locked_at = null,
    marks_locked_by = null,
    results_published_at = null,
    results_published_by = null,
    updated_by = v_actor,
    updated_at = now()
  where id = v_before.id
    and institution_id = v_before.institution_id
  returning * into v_after;

  update public.academic_assessment_mark_correction_requests
  set
    status = 'APPROVED',
    reviewed_by = v_actor,
    reviewed_at = now(),
    review_note = v_note,
    updated_at = now()
  where id = v_request.id
  returning * into v_request;

  perform public.academic_marks_write_required_audit(
    'MARKS_CORRECTION_APPROVE',
    v_after.id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    v_note
  );

  return v_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.save_academic_assessment_marks_draft(uuid, jsonb)
  from public, anon;
revoke all on function public.submit_academic_assessment_marks(uuid)
  from public, anon;
revoke all on function public.lock_academic_assessment_marks(uuid)
  from public, anon;
revoke all on function public.publish_academic_assessment_results(uuid)
  from public, anon;
revoke all on function public.request_academic_assessment_marks_correction(uuid, text)
  from public, anon;
revoke all on function public.review_academic_assessment_marks_correction(uuid, text, text)
  from public, anon;

grant execute on function public.save_academic_assessment_marks_draft(uuid, jsonb)
  to authenticated;
grant execute on function public.submit_academic_assessment_marks(uuid)
  to authenticated;
grant execute on function public.lock_academic_assessment_marks(uuid)
  to authenticated;
grant execute on function public.publish_academic_assessment_results(uuid)
  to authenticated;
grant execute on function public.request_academic_assessment_marks_correction(uuid, text)
  to authenticated;
grant execute on function public.review_academic_assessment_marks_correction(uuid, text, text)
  to authenticated;

revoke all on table public.academic_assessment_marks from public, anon, authenticated;
grant select on table public.academic_assessment_marks to authenticated;

revoke all on table public.academic_assessment_mark_correction_requests from public, anon, authenticated;
grant select on table public.academic_assessment_mark_correction_requests to authenticated;

-- ---------------------------------------------------------------------------
-- RLS — marks
-- ---------------------------------------------------------------------------
alter table public.academic_assessment_marks enable row level security;
alter table public.academic_assessment_marks force row level security;

create policy academic_assessment_marks_select_admin
on public.academic_assessment_marks
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_assessment_marks_select_coordinator
on public.academic_assessment_marks
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = academic_assessment_marks.assessment_id
      and a.institution_id = academic_assessment_marks.institution_id
      and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
  )
);

create policy academic_assessment_marks_select_faculty
on public.academic_assessment_marks
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = academic_assessment_marks.assessment_id
      and a.institution_id = academic_assessment_marks.institution_id
      and public.faculty_has_subject_assignment_for_date(
        a.programme_id,
        a.batch_id,
        a.semester_id,
        a.section_id,
        a.subject_id,
        public.academic_assessment_civil_date(a.institution_id, a.starts_at)
      )
  )
);

-- Own published marks only (historical: do not require ACTIVE enrolment)
create policy academic_assessment_marks_select_student_published
on public.academic_assessment_marks
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and student_profile_id = public.current_student_profile_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = academic_assessment_marks.assessment_id
      and a.institution_id = academic_assessment_marks.institution_id
      and a.results_published_at is not null
  )
);

-- ---------------------------------------------------------------------------
-- RLS — correction requests
-- ---------------------------------------------------------------------------
alter table public.academic_assessment_mark_correction_requests enable row level security;
alter table public.academic_assessment_mark_correction_requests force row level security;

create policy academic_assessment_mark_correction_select_admin
on public.academic_assessment_mark_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_assessment_mark_correction_select_coordinator
on public.academic_assessment_mark_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = academic_assessment_mark_correction_requests.assessment_id
      and a.institution_id = academic_assessment_mark_correction_requests.institution_id
      and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
  )
);

create policy academic_assessment_mark_correction_select_faculty
on public.academic_assessment_mark_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_assessments a
    where a.id = academic_assessment_mark_correction_requests.assessment_id
      and a.institution_id = academic_assessment_mark_correction_requests.institution_id
      and public.faculty_has_subject_assignment_for_date(
        a.programme_id,
        a.batch_id,
        a.semester_id,
        a.section_id,
        a.subject_id,
        public.academic_assessment_civil_date(a.institution_id, a.starts_at)
      )
  )
);
