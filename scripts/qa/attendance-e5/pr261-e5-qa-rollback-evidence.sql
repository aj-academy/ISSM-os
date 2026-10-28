-- =============================================================================
-- PR #261 QA rollback EVIDENCE only (not an automatic rollback runner)
-- Captures pre-E5 definitions that 20261026120000 replaces.
-- QA: wfjfqrhrvfxhtehipnwv  |  Production ulfpefapjpglqrqbmgxp: FORBIDDEN
--
-- If a manual rollback is ever approved AFTER a successful E5 install:
--   1) Restore the function bodies and policies below (adapt DROP POLICY IF EXISTS).
--   2) Drop E5-only objects:
--        - policies student_academic_enrolments_select_class_teacher,
--          student_profiles_select_class_teacher
--        - functions faculty_is_active_class_teacher_for_section,
--          faculty_is_current_class_teacher, academic_attendance_faculty_can_access,
--          list_academic_attendance_session_roster,
--          academic_attendance_sessions_protect_identity
--        - trigger academic_attendance_sessions_protect_identity
--        - constraint academic_attendance_sessions_class_teacher_mode_check
--        - index academic_attendance_sessions_class_teacher_idx
--        - column class_teacher_assignment_id (only if unused)
--   3) DELETE ledger row version='20261026120000' only after schema reverse is verified.
-- Do NOT run this file blindly. Prefer transaction + explicit owner approval.
-- =============================================================================

-- ---------- Pre-E5 helper functions (20260922130100) ----------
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

-- ---------- Pre-E5 policies ----------
-- From 20260922120100_academics_attendance_foundation.sql (pre-E5 faculty session policies)
create policy academic_attendance_sessions_select_faculty
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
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

-- From 20260922180000_academics_attendance_policy_9d.sql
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
