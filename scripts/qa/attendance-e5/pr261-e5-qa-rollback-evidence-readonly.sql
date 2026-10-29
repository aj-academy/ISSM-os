-- =============================================================================
-- PR #261 QA rollback evidence — READ ONLY capture
-- Target: QA wfjfqrhrvfxhtehipnwv ONLY
-- Forbidden: production ulfpefapjpglqrqbmgxp
--
-- Companion to (DO NOT RUN for inspection):
--   scripts/qa/attendance-e5/pr261-e5-qa-rollback-evidence.sql
-- That original file contains executable CREATE/DROP DDL and is NOT safe to
-- paste into the SQL Editor for "viewing" evidence.
--
-- This file:
--   - Uses an explicit READ ONLY transaction (writes abort).
--   - Only SELECT / catalog reads.
--   - Does not CREATE, REPLACE, DROP, ALTER, INSERT, UPDATE, DELETE, GRANT,
--     REVOKE, TRUNCATE, or run dynamic SQL.
-- =============================================================================

begin;
set transaction read only;

-- 1) Live helper functions currently installed (post- or pre-E5).
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as args,
  pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'academic_attendance_session_faculty_assigned',
    'academic_attendance_can_mark_draft_session',
    'academic_attendance_can_staff_access_session',
    'academic_attendance_entry_session_submitted',
    'academic_attendance_correction_faculty_assigned',
    'academic_attendance_faculty_can_access',
    'faculty_is_active_class_teacher_for_section',
    'faculty_is_current_class_teacher',
    'academic_attendance_sessions_protect_identity',
    'list_academic_attendance_session_roster'
  )
order by p.proname, args;

-- 2) Live policies E5 replaces or adds.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and policyname in (
    'academic_attendance_sessions_select_faculty',
    'academic_attendance_sessions_insert_faculty',
    'academic_attendance_sessions_update_faculty',
    'academic_attendance_college_leave_select_faculty',
    'student_academic_enrolments_select_class_teacher',
    'student_profiles_select_class_teacher'
  )
order by tablename, policyname;

-- 3) Protect-identity trigger presence (E5-only when installed).
select
  n.nspname as schema_name,
  c.relname as table_name,
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid) as trigger_def
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'academic_attendance_sessions'
  and t.tgname = 'academic_attendance_sessions_protect_identity'
  and not t.tgisinternal;

-- 4) EXECUTE grants on attendance helper / E5 functions (read-only privilege view).
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as args,
  r.rolname as grantee,
  has_function_privilege(r.oid, p.oid, 'EXECUTE') as has_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join pg_roles r
where n.nspname = 'public'
  and p.proname in (
    'academic_attendance_session_faculty_assigned',
    'academic_attendance_can_mark_draft_session',
    'academic_attendance_can_staff_access_session',
    'academic_attendance_entry_session_submitted',
    'academic_attendance_correction_faculty_assigned',
    'academic_attendance_faculty_can_access',
    'faculty_is_active_class_teacher_for_section',
    'faculty_is_current_class_teacher',
    'academic_attendance_sessions_protect_identity',
    'list_academic_attendance_session_roster'
  )
  and r.rolname in ('anon', 'authenticated', 'service_role', 'postgres')
order by p.proname, r.rolname;

-- 5) Archived pre-E5 text as SELECT output only (not executed DDL).
-- Source references: 20260922130100, 20260922120100, 20260922180000.
select *
from (
  values
    (
      'function'::text,
      'academic_attendance_session_faculty_assigned(uuid)'::text,
      $archive$create or replace function public.academic_attendance_session_faculty_assigned(p_session_id uuid)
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
$$;$archive$::text
    ),
    (
      'function',
      'academic_attendance_can_mark_draft_session(uuid)',
      $archive$create or replace function public.academic_attendance_can_mark_draft_session(p_session_id uuid)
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
$$;$archive$
    ),
    (
      'function',
      'academic_attendance_can_staff_access_session(uuid)',
      $archive$create or replace function public.academic_attendance_can_staff_access_session(p_session_id uuid)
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
$$;$archive$
    ),
    (
      'function',
      'academic_attendance_entry_session_submitted(uuid)',
      $archive$create or replace function public.academic_attendance_entry_session_submitted(p_entry_id uuid)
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
$$;$archive$
    ),
    (
      'function',
      'academic_attendance_correction_faculty_assigned(uuid)',
      $archive$create or replace function public.academic_attendance_correction_faculty_assigned(p_entry_id uuid)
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
$$;$archive$
    ),
    (
      'policy',
      'academic_attendance_sessions_select_faculty',
      $archive$create policy academic_attendance_sessions_select_faculty
on public.academic_attendance_sessions
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
);$archive$
    ),
    (
      'policy',
      'academic_attendance_sessions_insert_faculty',
      $archive$create policy academic_attendance_sessions_insert_faculty
on public.academic_attendance_sessions
for insert to authenticated
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, subject_id)
  and created_by = auth.uid()
  and status = 'DRAFT'
);$archive$
    ),
    (
      'policy',
      'academic_attendance_sessions_update_faculty',
      $archive$create policy academic_attendance_sessions_update_faculty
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
);$archive$
    ),
    (
      'policy',
      'academic_attendance_college_leave_select_faculty',
      $archive$drop policy if exists academic_attendance_college_leave_select_faculty
  on public.academic_attendance_college_leave;
create policy academic_attendance_college_leave_select_faculty
on public.academic_attendance_college_leave
for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_has_assignment(programme_id, batch_id, semester_id, section_id, null)
);$archive$
    )
) as archive(object_kind, object_name, pre_e5_definition_text);

commit;
