-- ISSM College OS
-- Phase 9D: Final Attendance policy alignment
-- - Remove student-level LEAVE (convert DEV LEAVE → ABSENT)
-- - Add session conduct_status (separate from lifecycle DRAFT/SUBMITTED/LOCKED)
-- - College Leave declarations at section academic scope
-- - RPCs: mark period not conducted; cancel submitted conducted session
-- Does NOT edit historical 9A / 9A.1 migrations.

-- ---------------------------------------------------------------------------
-- 1) Convert disposable student LEAVE → ABSENT (pre-production Attendance only)
-- ---------------------------------------------------------------------------
do $$
declare
  leave_entries int;
  leave_corr int;
begin
  select count(*) into leave_entries
  from public.academic_attendance_entries
  where status = 'LEAVE';

  select count(*) into leave_corr
  from public.academic_attendance_correction_requests
  where original_status = 'LEAVE' or requested_status = 'LEAVE';

  raise notice 'phase9d_leave_entries=%', leave_entries;
  raise notice 'phase9d_leave_corrections=%', leave_corr;

  update public.academic_attendance_entries
  set status = 'ABSENT', updated_at = now()
  where status = 'LEAVE';

  update public.academic_attendance_correction_requests
  set original_status = 'ABSENT', updated_at = now()
  where original_status = 'LEAVE';

  update public.academic_attendance_correction_requests
  set requested_status = 'ABSENT', updated_at = now()
  where requested_status = 'LEAVE';

  -- Drop rows that would violate original <> requested after conversion
  delete from public.academic_attendance_correction_requests
  where original_status = requested_status;
end $$;

alter table public.academic_attendance_entries
  drop constraint if exists academic_attendance_entries_status_check;
alter table public.academic_attendance_entries
  add constraint academic_attendance_entries_status_check
  check (status in ('PRESENT', 'ABSENT', 'OD'));

alter table public.academic_attendance_correction_requests
  drop constraint if exists academic_attendance_correction_original_status_check;
alter table public.academic_attendance_correction_requests
  add constraint academic_attendance_correction_original_status_check
  check (original_status in ('PRESENT', 'ABSENT', 'OD'));

alter table public.academic_attendance_correction_requests
  drop constraint if exists academic_attendance_correction_requested_status_check;
alter table public.academic_attendance_correction_requests
  add constraint academic_attendance_correction_requested_status_check
  check (requested_status in ('PRESENT', 'ABSENT', 'OD'));

comment on column public.academic_attendance_entries.status is
  'PRESENT | ABSENT | OD. OD = Official Duty / Approved Leave (counts as attended). Personal leave is ABSENT.';

-- ---------------------------------------------------------------------------
-- 2) Session conduct status (orthogonal to lifecycle status)
-- ---------------------------------------------------------------------------
alter table public.academic_attendance_sessions
  add column if not exists conduct_status text not null default 'CONDUCTED',
  add column if not exists conduct_reason text,
  add column if not exists conduct_marked_by uuid references public.users (id) on delete restrict,
  add column if not exists conduct_marked_at timestamptz;

alter table public.academic_attendance_sessions
  drop constraint if exists academic_attendance_sessions_conduct_status_check;
alter table public.academic_attendance_sessions
  add constraint academic_attendance_sessions_conduct_status_check
  check (conduct_status in ('CONDUCTED', 'NO_CLASS', 'FACULTY_LEAVE', 'COLLEGE_LEAVE', 'CANCELLED'));

alter table public.academic_attendance_sessions
  drop constraint if exists academic_attendance_sessions_conduct_reason_len_check;
alter table public.academic_attendance_sessions
  add constraint academic_attendance_sessions_conduct_reason_len_check
  check (conduct_reason is null or char_length(trim(conduct_reason)) <= 2000);

comment on column public.academic_attendance_sessions.conduct_status is
  'CONDUCTED | NO_CLASS | FACULTY_LEAVE | COLLEGE_LEAVE | CANCELLED. Only CONDUCTED periods count in academic %. Lifecycle status remains DRAFT/SUBMITTED/LOCKED.';
comment on column public.academic_attendance_sessions.status is
  'Lifecycle: DRAFT | SUBMITTED | LOCKED. Separate from conduct_status.';

create index if not exists academic_attendance_sessions_conduct_idx
  on public.academic_attendance_sessions (institution_id, attendance_date, conduct_status);

-- ---------------------------------------------------------------------------
-- 3) College Leave declarations (section academic scope)
-- ---------------------------------------------------------------------------
create table if not exists public.academic_attendance_college_leave (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  attendance_date date not null,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  reason text not null,
  created_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_attendance_college_leave_reason_len_check
    check (char_length(trim(reason)) >= 3 and char_length(trim(reason)) <= 2000)
);

comment on table public.academic_attendance_college_leave is
  'College Leave for a civil date at programme/batch/semester/section scope. Not a student status. Excludes academic attendance for that scope/date.';

create unique index if not exists academic_attendance_college_leave_scope_uidx
  on public.academic_attendance_college_leave (
    institution_id, section_id, attendance_date
  );

create index if not exists academic_attendance_college_leave_date_idx
  on public.academic_attendance_college_leave (institution_id, attendance_date);

create trigger academic_attendance_college_leave_set_updated_at
before update on public.academic_attendance_college_leave
for each row execute function public.set_updated_at();

revoke all on table public.academic_attendance_college_leave from public, anon, authenticated;
grant select, insert, update on table public.academic_attendance_college_leave to authenticated;

alter table public.academic_attendance_college_leave enable row level security;
alter table public.academic_attendance_college_leave force row level security;

drop policy if exists academic_attendance_college_leave_select_admin
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_admin
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
);

drop policy if exists academic_attendance_college_leave_select_coordinator
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_coordinator
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
);

drop policy if exists academic_attendance_college_leave_select_faculty
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_faculty
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, null)
);

drop policy if exists academic_attendance_college_leave_select_student
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_student
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.student_academic_enrolments e
    where e.student_profile_id = public.current_student_profile_id()
      and e.status = 'ACTIVE'
      and e.programme_id = academic_attendance_college_leave.programme_id
      and e.batch_id = academic_attendance_college_leave.batch_id
      and e.semester_id = academic_attendance_college_leave.semester_id
      and e.section_id = academic_attendance_college_leave.section_id
  )
);

drop policy if exists academic_attendance_college_leave_insert_admin
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_insert_admin
on public.academic_attendance_college_leave
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and created_by = auth.uid()
);

drop policy if exists academic_attendance_college_leave_insert_coordinator
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_insert_coordinator
on public.academic_attendance_college_leave
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  and created_by = auth.uid()
);

-- ---------------------------------------------------------------------------
-- 4) Student session visibility: enrolment match (not only entries)
-- ---------------------------------------------------------------------------
drop policy if exists academic_attendance_sessions_select_student
  on public.academic_attendance_sessions;
create policy academic_attendance_sessions_select_student
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    public.academic_attendance_student_has_entry(id)
    or exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = public.current_student_profile_id()
        and e.status = 'ACTIVE'
        and e.programme_id = academic_attendance_sessions.programme_id
        and e.batch_id = academic_attendance_sessions.batch_id
        and e.semester_id = academic_attendance_sessions.semester_id
        and e.section_id = academic_attendance_sessions.section_id
    )
  )
);

-- ---------------------------------------------------------------------------
-- 5) Faculty: mark assigned PERIOD_WISE DRAFT session as not conducted
-- ---------------------------------------------------------------------------
create or replace function public.mark_academic_attendance_session_not_conducted(
  p_session_id uuid,
  p_conduct_status text,
  p_reason text default null
)
returns public.academic_attendance_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  sess public.academic_attendance_sessions%rowtype;
  reason_trim text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if actor is null then
    raise exception 'FORBIDDEN';
  end if;
  if p_conduct_status not in ('NO_CLASS', 'FACULTY_LEAVE') then
    raise exception 'VALIDATION_ERROR:conduct_status';
  end if;

  select * into sess
  from public.academic_attendance_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if sess.institution_id <> public.current_app_user_institution_id() then
    raise exception 'FORBIDDEN';
  end if;

  if sess.mode <> 'PERIOD_WISE' then
    raise exception 'VALIDATION_ERROR:period_wise_only';
  end if;

  if sess.status <> 'DRAFT' then
    raise exception 'ATTENDANCE_SESSION_NOT_DRAFT';
  end if;

  if sess.conduct_status <> 'CONDUCTED' then
    raise exception 'ATTENDANCE_ALREADY_NOT_CONDUCTED';
  end if;

  if not (
    public.is_academic_admin()
    or public.academic_attendance_session_faculty_assigned(sess.id)
  ) then
    raise exception 'FORBIDDEN';
  end if;

  -- Remove draft student entries (audit retained via application writeAuditLog)
  delete from public.academic_attendance_entries
  where attendance_session_id = sess.id;

  update public.academic_attendance_sessions
  set
    conduct_status = p_conduct_status,
    conduct_reason = reason_trim,
    conduct_marked_by = actor,
    conduct_marked_at = now(),
    status = 'SUBMITTED',
    submitted_by = actor,
    submitted_at = now(),
    updated_at = now()
  where id = sess.id
  returning * into sess;

  return sess;
end;
$$;

revoke all on function public.mark_academic_attendance_session_not_conducted(uuid, text, text)
  from public, anon;
grant execute on function public.mark_academic_attendance_session_not_conducted(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Coordinator/Admin: cancel a submitted CONDUCTED session (keep entries)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_academic_attendance_session(
  p_session_id uuid,
  p_reason text
)
returns public.academic_attendance_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  sess public.academic_attendance_sessions%rowtype;
  reason_trim text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if actor is null then
    raise exception 'FORBIDDEN';
  end if;
  if reason_trim is null or char_length(reason_trim) < 3 then
    raise exception 'VALIDATION_ERROR:reason';
  end if;

  select * into sess
  from public.academic_attendance_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if sess.institution_id <> public.current_app_user_institution_id() then
    raise exception 'FORBIDDEN';
  end if;

  if not (
    public.is_academic_admin()
    or (
      public.is_faculty_coordinator()
      and public.coordinator_has_scope(
        sess.programme_id, sess.batch_id, sess.semester_id, sess.section_id
      )
    )
  ) then
    raise exception 'FORBIDDEN';
  end if;

  if sess.status = 'DRAFT' then
    raise exception 'VALIDATION_ERROR:use_not_conducted_for_draft';
  end if;

  if sess.conduct_status <> 'CONDUCTED' then
    raise exception 'ATTENDANCE_ALREADY_NOT_CONDUCTED';
  end if;

  update public.academic_attendance_sessions
  set
    conduct_status = 'CANCELLED',
    conduct_reason = reason_trim,
    conduct_marked_by = actor,
    conduct_marked_at = now(),
    updated_at = now()
  where id = sess.id
  returning * into sess;

  return sess;
end;
$$;

revoke all on function public.cancel_academic_attendance_session(uuid, text)
  from public, anon;
grant execute on function public.cancel_academic_attendance_session(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Apply College Leave to existing DRAFT sessions for that section/date
-- ---------------------------------------------------------------------------
create or replace function public.apply_academic_attendance_college_leave(
  p_leave_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  leave_row public.academic_attendance_college_leave%rowtype;
  updated_count integer := 0;
begin
  if actor is null then
    raise exception 'FORBIDDEN';
  end if;

  select * into leave_row
  from public.academic_attendance_college_leave
  where id = p_leave_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if leave_row.institution_id <> public.current_app_user_institution_id() then
    raise exception 'FORBIDDEN';
  end if;

  if not (
    public.is_academic_admin()
    or (
      public.is_faculty_coordinator()
      and public.coordinator_has_scope(
        leave_row.programme_id, leave_row.batch_id, leave_row.semester_id, leave_row.section_id
      )
    )
  ) then
    raise exception 'FORBIDDEN';
  end if;

  with targets as (
    select s.id
    from public.academic_attendance_sessions s
    where s.institution_id = leave_row.institution_id
      and s.attendance_date = leave_row.attendance_date
      and s.programme_id = leave_row.programme_id
      and s.batch_id = leave_row.batch_id
      and s.semester_id = leave_row.semester_id
      and s.section_id = leave_row.section_id
      and s.status = 'DRAFT'
      and s.conduct_status = 'CONDUCTED'
  ),
  cleared as (
    delete from public.academic_attendance_entries e
    using targets t
    where e.attendance_session_id = t.id
    returning e.id
  ),
  touched as (
    update public.academic_attendance_sessions s
    set
      conduct_status = 'COLLEGE_LEAVE',
      conduct_reason = leave_row.reason,
      conduct_marked_by = actor,
      conduct_marked_at = now(),
      status = 'SUBMITTED',
      submitted_by = coalesce(s.submitted_by, actor),
      submitted_at = coalesce(s.submitted_at, now()),
      updated_at = now()
    from targets t
    where s.id = t.id
    returning s.id
  )
  select count(*) into updated_count from touched;

  return updated_count;
end;
$$;

revoke all on function public.apply_academic_attendance_college_leave(uuid)
  from public, anon;
grant execute on function public.apply_academic_attendance_college_leave(uuid)
  to authenticated;
