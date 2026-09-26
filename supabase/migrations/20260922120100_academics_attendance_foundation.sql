-- ISSM College OS
-- Phase 9A: Academics Attendance foundation (sessions, entries, corrections)
-- Additive only. Does NOT create Faculty/Student/Coordinator Attendance UI.
-- Separate from Placement drive attendance (placement_drive_attendance).
-- Apply after Phase 2–7 Academics migrations and Phase 8F academic admin helpers.

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------
create table public.academic_attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attendance_date date not null,
  mode text not null,
  daily_slot text,
  timetable_entry_id uuid references public.timetable_entries (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  faculty_assignment_id uuid references public.faculty_assignments (id) on delete restrict,
  subject_id uuid references public.subjects (id) on delete restrict,
  status text not null default 'DRAFT',
  created_by uuid not null references public.users (id) on delete restrict,
  submitted_by uuid references public.users (id) on delete restrict,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_attendance_sessions_mode_check
    check (mode in ('TWICE_DAILY', 'PERIOD_WISE')),
  constraint academic_attendance_sessions_daily_slot_check
    check (daily_slot is null or daily_slot in ('MORNING', 'AFTERNOON')),
  constraint academic_attendance_sessions_status_check
    check (status in ('DRAFT', 'SUBMITTED', 'LOCKED')),
  constraint academic_attendance_sessions_twice_daily_shape_check
    check (
      mode <> 'TWICE_DAILY'
      or (
        daily_slot is not null
        and timetable_entry_id is null
      )
    ),
  constraint academic_attendance_sessions_period_wise_shape_check
    check (
      mode <> 'PERIOD_WISE'
      or (
        daily_slot is null
        and timetable_entry_id is not null
        and faculty_assignment_id is not null
        and subject_id is not null
      )
    ),
  constraint academic_attendance_sessions_submitted_fields_check
    check (
      (status = 'DRAFT' and submitted_by is null and submitted_at is null)
      or (status in ('SUBMITTED', 'LOCKED') and submitted_by is not null and submitted_at is not null)
    )
);

comment on table public.academic_attendance_sessions is
  'One Academics attendance-taking event. TWICE_DAILY uses MORNING/AFTERNOON slots; PERIOD_WISE binds timetable_entry_id + civil attendance_date.';
comment on column public.academic_attendance_sessions.daily_slot is
  'TWICE_DAILY only. Business defaults: MORNING ~ 09:00, AFTERNOON ~ 13:30 institution-local. Marking timestamp is separate.';
comment on column public.academic_attendance_sessions.timetable_entry_id is
  'PERIOD_WISE only. Occurrence identity is (timetable_entry_id, attendance_date); no second timetable model.';
comment on column public.academic_attendance_sessions.status is
  'DRAFT editable; SUBMITTED/LOCKED block direct entry edits (correction workflow required).';

create unique index academic_attendance_sessions_twice_daily_uidx
  on public.academic_attendance_sessions (institution_id, section_id, attendance_date, daily_slot)
  where mode = 'TWICE_DAILY';

create unique index academic_attendance_sessions_period_wise_uidx
  on public.academic_attendance_sessions (institution_id, timetable_entry_id, attendance_date)
  where mode = 'PERIOD_WISE' and timetable_entry_id is not null;

create index academic_attendance_sessions_institution_date_idx
  on public.academic_attendance_sessions (institution_id, attendance_date, status);
create index academic_attendance_sessions_section_date_idx
  on public.academic_attendance_sessions (section_id, attendance_date);
create index academic_attendance_sessions_assignment_idx
  on public.academic_attendance_sessions (faculty_assignment_id)
  where faculty_assignment_id is not null;
create index academic_attendance_sessions_scope_idx
  on public.academic_attendance_sessions (programme_id, batch_id, semester_id, section_id);

create trigger academic_attendance_sessions_set_updated_at
before update on public.academic_attendance_sessions
for each row execute function public.set_updated_at();

create unique index academic_attendance_sessions_id_institution_uidx
  on public.academic_attendance_sessions (id, institution_id);

-- ---------------------------------------------------------------------------
-- Entries
-- ---------------------------------------------------------------------------
create table public.academic_attendance_entries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attendance_session_id uuid not null references public.academic_attendance_sessions (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  student_enrolment_id uuid not null references public.student_academic_enrolments (id) on delete restrict,
  status text not null,
  marked_by uuid not null references public.users (id) on delete restrict,
  marked_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_attendance_entries_status_check
    check (status in ('PRESENT', 'ABSENT', 'OD', 'LEAVE')),
  constraint academic_attendance_entries_session_institution_fkey
    foreign key (attendance_session_id, institution_id)
    references public.academic_attendance_sessions (id, institution_id)
    on delete restrict
);

create unique index academic_attendance_entries_session_student_uidx
  on public.academic_attendance_entries (attendance_session_id, student_profile_id);

create unique index academic_attendance_entries_id_institution_uidx
  on public.academic_attendance_entries (id, institution_id);

create index academic_attendance_entries_institution_session_idx
  on public.academic_attendance_entries (institution_id, attendance_session_id);
create index academic_attendance_entries_student_idx
  on public.academic_attendance_entries (student_profile_id, attendance_session_id);
create index academic_attendance_entries_enrolment_idx
  on public.academic_attendance_entries (student_enrolment_id);

comment on table public.academic_attendance_entries is
  'One student status for one attendance session. Roster must come from ACTIVE student_academic_enrolments.';
comment on column public.academic_attendance_entries.status is
  'PRESENT | ABSENT | OD | LEAVE. OD counts as attended for threshold %. LEAVE threshold treatment is product-unresolved.';

create trigger academic_attendance_entries_set_updated_at
before update on public.academic_attendance_entries
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Correction requests (decision fields on same row for atomic review)
-- ---------------------------------------------------------------------------
create table public.academic_attendance_correction_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attendance_entry_id uuid not null references public.academic_attendance_entries (id) on delete restrict,
  original_status text not null,
  requested_status text not null,
  reason text not null,
  requested_by uuid not null references public.users (id) on delete restrict,
  requested_at timestamptz not null default now(),
  status text not null default 'PENDING',
  reviewed_by uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  review_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_attendance_correction_original_status_check
    check (original_status in ('PRESENT', 'ABSENT', 'OD', 'LEAVE')),
  constraint academic_attendance_correction_requested_status_check
    check (requested_status in ('PRESENT', 'ABSENT', 'OD', 'LEAVE')),
  constraint academic_attendance_correction_status_check
    check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  constraint academic_attendance_correction_reason_len_check
    check (char_length(trim(reason)) >= 3 and char_length(reason) <= 2000),
  constraint academic_attendance_correction_status_change_check
    check (original_status <> requested_status),
  constraint academic_attendance_correction_review_fields_check
    check (
      (status = 'PENDING' and reviewed_by is null and reviewed_at is null)
      or (status in ('APPROVED', 'REJECTED') and reviewed_by is not null and reviewed_at is not null)
    ),
  constraint academic_attendance_correction_entry_institution_fkey
    foreign key (attendance_entry_id, institution_id)
    references public.academic_attendance_entries (id, institution_id)
    on delete restrict
);

create unique index academic_attendance_correction_pending_entry_uidx
  on public.academic_attendance_correction_requests (attendance_entry_id)
  where status = 'PENDING';

create index academic_attendance_correction_institution_status_idx
  on public.academic_attendance_correction_requests (institution_id, status, requested_at desc);
create index academic_attendance_correction_entry_idx
  on public.academic_attendance_correction_requests (attendance_entry_id, status);

comment on table public.academic_attendance_correction_requests is
  'Post-submit correction requests. FACULTY_COORDINATOR approves/rejects in scope. Approval applies entry status atomically via RPC.';

create trigger academic_attendance_correction_requests_set_updated_at
before update on public.academic_attendance_correction_requests
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Lock: prevent direct entry mutation after session submit (unless RPC flag)
-- ---------------------------------------------------------------------------
create or replace function public.academic_attendance_entries_enforce_lock()
returns trigger
language plpgsql
as $$
declare
  session_status text;
  allow_correction text;
begin
  select s.status into session_status
  from public.academic_attendance_sessions s
  where s.id = new.attendance_session_id;

  if session_status is null then
    raise exception 'ATTENDANCE_SESSION_NOT_FOUND';
  end if;

  if session_status in ('SUBMITTED', 'LOCKED') then
    begin
      allow_correction := current_setting('app.academic_attendance_allow_correction', true);
    exception
      when others then
        allow_correction := '';
    end;
    if allow_correction is distinct from 'on' then
      raise exception 'ATTENDANCE_SESSION_LOCKED'
        using errcode = 'P0001',
          hint = 'Submitted attendance cannot be edited directly. Use a correction request.';
    end if;
  end if;

  return new;
end;
$$;

create trigger academic_attendance_entries_enforce_lock
before update on public.academic_attendance_entries
for each row execute function public.academic_attendance_entries_enforce_lock();

create or replace function public.academic_attendance_sessions_protect_submitted()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('SUBMITTED', 'LOCKED') and new.status = 'DRAFT' then
    raise exception 'ATTENDANCE_CANNOT_REOPEN'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger academic_attendance_sessions_protect_submitted
before update on public.academic_attendance_sessions
for each row execute function public.academic_attendance_sessions_protect_submitted();

-- ---------------------------------------------------------------------------
-- Atomic correction apply / reject
-- ---------------------------------------------------------------------------
create or replace function public.apply_academic_attendance_correction(
  p_request_id uuid,
  p_review_comment text default null
)
returns public.academic_attendance_correction_requests
language plpgsql
security invoker
set search_path = public
as $$
declare
  req public.academic_attendance_correction_requests%rowtype;
  entry_row public.academic_attendance_entries%rowtype;
  session_row public.academic_attendance_sessions%rowtype;
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into req
  from public.academic_attendance_correction_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if req.status <> 'PENDING' then
    raise exception 'ATTENDANCE_CORRECTION_NOT_PENDING' using errcode = 'P0001';
  end if;

  if req.requested_by = actor and not public.is_academic_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001',
      hint = 'Faculty cannot approve their own correction request.';
  end if;

  select * into entry_row
  from public.academic_attendance_entries
  where id = req.attendance_entry_id
  for update;

  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if entry_row.status <> req.original_status then
    raise exception 'ATTENDANCE_CORRECTION_STALE' using errcode = 'P0001';
  end if;

  select * into session_row
  from public.academic_attendance_sessions
  where id = entry_row.attendance_session_id;

  if not public.is_academic_admin() then
    if not public.is_faculty_coordinator() then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
    if not public.coordinator_has_scope(
      session_row.programme_id,
      session_row.batch_id,
      session_row.semester_id,
      session_row.section_id
    ) then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
  end if;

  perform set_config('app.academic_attendance_allow_correction', 'on', true);

  update public.academic_attendance_entries
  set
    status = req.requested_status,
    updated_by = actor,
    updated_at = now()
  where id = entry_row.id;

  update public.academic_attendance_correction_requests
  set
    status = 'APPROVED',
    reviewed_by = actor,
    reviewed_at = now(),
    review_comment = nullif(trim(coalesce(p_review_comment, '')), ''),
    updated_at = now()
  where id = req.id
  returning * into req;

  return req;
end;
$$;

create or replace function public.reject_academic_attendance_correction(
  p_request_id uuid,
  p_review_comment text default null
)
returns public.academic_attendance_correction_requests
language plpgsql
security invoker
set search_path = public
as $$
declare
  req public.academic_attendance_correction_requests%rowtype;
  entry_row public.academic_attendance_entries%rowtype;
  session_row public.academic_attendance_sessions%rowtype;
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into req
  from public.academic_attendance_correction_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if req.status <> 'PENDING' then
    raise exception 'ATTENDANCE_CORRECTION_NOT_PENDING' using errcode = 'P0001';
  end if;

  select * into entry_row
  from public.academic_attendance_entries
  where id = req.attendance_entry_id;

  select * into session_row
  from public.academic_attendance_sessions
  where id = entry_row.attendance_session_id;

  if not public.is_academic_admin() then
    if not public.is_faculty_coordinator() then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
    if not public.coordinator_has_scope(
      session_row.programme_id,
      session_row.batch_id,
      session_row.semester_id,
      session_row.section_id
    ) then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
  end if;

  update public.academic_attendance_correction_requests
  set
    status = 'REJECTED',
    reviewed_by = actor,
    reviewed_at = now(),
    review_comment = nullif(trim(coalesce(p_review_comment, '')), ''),
    updated_at = now()
  where id = req.id
  returning * into req;

  return req;
end;
$$;

revoke all on function public.apply_academic_attendance_correction(uuid, text) from public, anon;
revoke all on function public.reject_academic_attendance_correction(uuid, text) from public, anon;
grant execute on function public.apply_academic_attendance_correction(uuid, text) to authenticated;
grant execute on function public.reject_academic_attendance_correction(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Grants + RLS
-- ---------------------------------------------------------------------------
revoke all on table public.academic_attendance_sessions from public, anon, authenticated;
revoke all on table public.academic_attendance_entries from public, anon, authenticated;
revoke all on table public.academic_attendance_correction_requests from public, anon, authenticated;

grant select, insert, update on table public.academic_attendance_sessions to authenticated;
grant select, insert, update on table public.academic_attendance_entries to authenticated;
grant select, insert, update on table public.academic_attendance_correction_requests to authenticated;

alter table public.academic_attendance_sessions enable row level security;
alter table public.academic_attendance_sessions force row level security;
alter table public.academic_attendance_entries enable row level security;
alter table public.academic_attendance_entries force row level security;
alter table public.academic_attendance_correction_requests enable row level security;
alter table public.academic_attendance_correction_requests force row level security;

-- Sessions SELECT
create policy academic_attendance_sessions_select_admin
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_attendance_sessions_select_coordinator
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
);

create policy academic_attendance_sessions_select_faculty
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
);

create policy academic_attendance_sessions_select_student
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_attendance_entries e
    where e.attendance_session_id = academic_attendance_sessions.id
      and e.student_profile_id = public.current_student_profile_id()
  )
);

-- Sessions INSERT
create policy academic_attendance_sessions_insert_admin
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and created_by = auth.uid()
  and status = 'DRAFT'
);

create policy academic_attendance_sessions_insert_coordinator
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  and created_by = auth.uid()
  and status = 'DRAFT'
);

create policy academic_attendance_sessions_insert_faculty
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
  and created_by = auth.uid()
  and status = 'DRAFT'
);

-- Sessions UPDATE
create policy academic_attendance_sessions_update_admin
on public.academic_attendance_sessions
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_attendance_sessions_update_coordinator
on public.academic_attendance_sessions
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
);

create policy academic_attendance_sessions_update_faculty
on public.academic_attendance_sessions
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
);

-- Entries SELECT
create policy academic_attendance_entries_select_admin
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_attendance_entries_select_coordinator
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = academic_attendance_entries.attendance_session_id
      and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
  )
);

create policy academic_attendance_entries_select_faculty
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = academic_attendance_entries.attendance_session_id
      and public.faculty_has_assignment(s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id)
  )
);

create policy academic_attendance_entries_select_student
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and student_profile_id = public.current_student_profile_id()
);

-- Entries INSERT/UPDATE (draft marking)
create policy academic_attendance_entries_insert_staff
on public.academic_attendance_entries
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and marked_by = auth.uid()
  and exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = academic_attendance_entries.attendance_session_id
      and s.institution_id = academic_attendance_entries.institution_id
      and s.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id)
      )
  )
);

create policy academic_attendance_entries_update_staff
on public.academic_attendance_entries
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = academic_attendance_entries.attendance_session_id
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id)
      )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
);

-- Correction requests
create policy academic_attendance_correction_select_admin
on public.academic_attendance_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

create policy academic_attendance_correction_select_coordinator
on public.academic_attendance_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = academic_attendance_correction_requests.attendance_entry_id
      and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
  )
);

create policy academic_attendance_correction_select_faculty
on public.academic_attendance_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    requested_by = auth.uid()
    or exists (
      select 1
      from public.academic_attendance_entries e
      join public.academic_attendance_sessions s on s.id = e.attendance_session_id
      where e.id = academic_attendance_correction_requests.attendance_entry_id
        and public.faculty_has_assignment(s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id)
    )
  )
);

create policy academic_attendance_correction_insert_staff
on public.academic_attendance_correction_requests
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and requested_by = auth.uid()
  and status = 'PENDING'
  and exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = academic_attendance_correction_requests.attendance_entry_id
      and e.institution_id = academic_attendance_correction_requests.institution_id
      and s.status in ('SUBMITTED', 'LOCKED')
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id)
      )
  )
);

create policy academic_attendance_correction_update_reviewers
on public.academic_attendance_correction_requests
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.is_academic_admin()
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.academic_attendance_entries e
        join public.academic_attendance_sessions s on s.id = e.attendance_session_id
        where e.id = academic_attendance_correction_requests.attendance_entry_id
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
      )
    )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
);
