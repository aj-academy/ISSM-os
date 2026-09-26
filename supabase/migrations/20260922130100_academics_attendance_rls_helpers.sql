-- ISSM College OS
-- Phase 9A.1: Fix Academics Attendance RLS recursion (sessions <-> entries)
-- Forward-only. Applied after 20260922120100_academics_attendance_foundation.

-- ---------------------------------------------------------------------------
-- SECURITY DEFINER helpers (bypass RLS on cross-table checks; pinned search_path)
-- ---------------------------------------------------------------------------
create or replace function public.academic_attendance_student_has_entry(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    where e.attendance_session_id = p_session_id
      and e.student_profile_id = public.current_student_profile_id()
  );
$$;

create or replace function public.academic_attendance_session_in_coordinator_scope(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
  );
$$;

create or replace function public.academic_attendance_session_faculty_assigned(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and public.faculty_has_assignment(
        s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id
      )
  );
$$;

create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and s.institution_id = public.current_app_user_institution_id()
      and s.status = 'DRAFT'
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(
          s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id
        )
      )
  );
$$;

create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_sessions s
    where s.id = p_session_id
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(
          s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id
        )
      )
  );
$$;

create or replace function public.academic_attendance_entry_session_submitted(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and e.institution_id = public.current_app_user_institution_id()
      and s.status in ('SUBMITTED', 'LOCKED')
      and (
        public.is_academic_admin()
        or (
          public.is_faculty_coordinator()
          and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
        )
        or public.faculty_has_assignment(
          s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id
        )
      )
  );
$$;

create or replace function public.academic_attendance_correction_in_coordinator_scope(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and public.coordinator_has_scope(s.programme_id, s.batch_id, s.semester_id, s.section_id)
  );
$$;

create or replace function public.academic_attendance_correction_faculty_assigned(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.academic_attendance_entries e
    join public.academic_attendance_sessions s on s.id = e.attendance_session_id
    where e.id = p_entry_id
      and public.faculty_has_assignment(
        s.programme_id, s.batch_id, s.semester_id, s.section_id, s.subject_id
      )
  );
$$;

revoke all on function public.academic_attendance_student_has_entry(uuid) from public, anon;
revoke all on function public.academic_attendance_session_in_coordinator_scope(uuid) from public, anon;
revoke all on function public.academic_attendance_session_faculty_assigned(uuid) from public, anon;
revoke all on function public.academic_attendance_can_mark_draft_session(uuid) from public, anon;
revoke all on function public.academic_attendance_can_staff_access_session(uuid) from public, anon;
revoke all on function public.academic_attendance_entry_session_submitted(uuid) from public, anon;
revoke all on function public.academic_attendance_correction_in_coordinator_scope(uuid) from public, anon;
revoke all on function public.academic_attendance_correction_faculty_assigned(uuid) from public, anon;

grant execute on function public.academic_attendance_student_has_entry(uuid) to authenticated;
grant execute on function public.academic_attendance_session_in_coordinator_scope(uuid) to authenticated;
grant execute on function public.academic_attendance_session_faculty_assigned(uuid) to authenticated;
grant execute on function public.academic_attendance_can_mark_draft_session(uuid) to authenticated;
grant execute on function public.academic_attendance_can_staff_access_session(uuid) to authenticated;
grant execute on function public.academic_attendance_entry_session_submitted(uuid) to authenticated;
grant execute on function public.academic_attendance_correction_in_coordinator_scope(uuid) to authenticated;
grant execute on function public.academic_attendance_correction_faculty_assigned(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Replace recursive policies
-- ---------------------------------------------------------------------------
drop policy if exists academic_attendance_sessions_select_student on public.academic_attendance_sessions;
create policy academic_attendance_sessions_select_student
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_student_has_entry(id)
);

drop policy if exists academic_attendance_entries_select_coordinator on public.academic_attendance_entries;
create policy academic_attendance_entries_select_coordinator
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.academic_attendance_session_in_coordinator_scope(attendance_session_id)
);

drop policy if exists academic_attendance_entries_select_faculty on public.academic_attendance_entries;
create policy academic_attendance_entries_select_faculty
on public.academic_attendance_entries
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_session_faculty_assigned(attendance_session_id)
);

drop policy if exists academic_attendance_entries_insert_staff on public.academic_attendance_entries;
create policy academic_attendance_entries_insert_staff
on public.academic_attendance_entries
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and marked_by = auth.uid()
  and public.academic_attendance_can_mark_draft_session(attendance_session_id)
);

drop policy if exists academic_attendance_entries_update_staff on public.academic_attendance_entries;
create policy academic_attendance_entries_update_staff
on public.academic_attendance_entries
for update to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.academic_attendance_can_staff_access_session(attendance_session_id)
)
with check (
  institution_id = public.current_app_user_institution_id()
);

drop policy if exists academic_attendance_correction_select_coordinator
on public.academic_attendance_correction_requests;
create policy academic_attendance_correction_select_coordinator
on public.academic_attendance_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_faculty_coordinator()
  and public.academic_attendance_correction_in_coordinator_scope(attendance_entry_id)
);

drop policy if exists academic_attendance_correction_select_faculty
on public.academic_attendance_correction_requests;
create policy academic_attendance_correction_select_faculty
on public.academic_attendance_correction_requests
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    requested_by = auth.uid()
    or public.academic_attendance_correction_faculty_assigned(attendance_entry_id)
  )
);

drop policy if exists academic_attendance_correction_insert_staff
on public.academic_attendance_correction_requests;
create policy academic_attendance_correction_insert_staff
on public.academic_attendance_correction_requests
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and requested_by = auth.uid()
  and status = 'PENDING'
  and public.academic_attendance_entry_session_submitted(attendance_entry_id)
);

drop policy if exists academic_attendance_correction_update_reviewers
on public.academic_attendance_correction_requests;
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
      and public.academic_attendance_correction_in_coordinator_scope(attendance_entry_id)
    )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
);
