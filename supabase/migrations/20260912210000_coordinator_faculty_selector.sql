-- ISSM College OS
-- Phase 6 security hardening: Coordinator faculty selector
-- Does not loosen student/faculty profile isolation.
-- Does not create timetable/attendance/assessment tables.

-- Coordinators must not SELECT faculty_profiles rows (full PII).
drop policy if exists faculty_profiles_select_coordinator on public.faculty_profiles;

-- Minimal mapping-safe faculty directory.
-- SECURITY DEFINER: needed so Coordinators can resolve employee_id/name for
-- assignment forms without a table-level SELECT policy.
-- Identity is always auth.uid() via is_super_admin / is_faculty_coordinator /
-- current_app_user_institution_id. No caller-supplied user id.
-- Returns only mapping fields. No phone, email, user_id, or auth data.
create or replace function public.list_faculty_mapping_options()
returns table (
  faculty_profile_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    fp.id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    fp.status
  from public.faculty_profiles fp
  where fp.institution_id = public.current_app_user_institution_id()
    and fp.status = 'ACTIVE'
    and public.current_app_user_is_active()
    and (
      public.is_super_admin()
      or public.is_faculty_coordinator()
    )
  order by fp.full_name
  limit 400;
$$;

revoke all on function public.list_faculty_mapping_options() from public, anon;
grant execute on function public.list_faculty_mapping_options() to authenticated;

comment on function public.list_faculty_mapping_options() is
  'SECURITY DEFINER. Mapping-safe ACTIVE faculty directory for Super Admin and Coordinator. Institution from session. No phone/email/user_id.';

-- Super Admin students-without-enrolment count. SECURITY INVOKER so RLS applies.
create or replace function public.count_active_students_without_enrolment()
returns integer
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::integer
  from public.student_profiles sp
  where sp.institution_id = public.current_app_user_institution_id()
    and sp.status = 'ACTIVE'
    and not exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = sp.id
        and e.status = 'ACTIVE'
    );
$$;

revoke all on function public.count_active_students_without_enrolment() from public, anon;
grant execute on function public.count_active_students_without_enrolment() to authenticated;

comment on function public.count_active_students_without_enrolment() is
  'SECURITY INVOKER. Count uses caller RLS. Super Admin sees institution active students with no ACTIVE enrolment.';

-- Boolean check so Coordinators can validate a selected faculty id without
-- reading faculty_profiles rows (no phone/email/user_id).
create or replace function public.faculty_is_selectable_for_mapping(p_faculty_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_profile_id
      and fp.institution_id = public.current_app_user_institution_id()
      and fp.status = 'ACTIVE'
      and public.current_app_user_is_active()
      and (
        public.is_super_admin()
        or public.is_faculty_coordinator()
      )
  );
$$;

revoke all on function public.faculty_is_selectable_for_mapping(uuid) from public, anon;
grant execute on function public.faculty_is_selectable_for_mapping(uuid) to authenticated;

comment on function public.faculty_is_selectable_for_mapping(uuid) is
  'SECURITY DEFINER. Returns whether an ACTIVE faculty in the session institution may be mapped. Identity from auth.uid(). No row payload.';

-- Super Admin dashboard aggregates. SECURITY INVOKER so RLS still applies.
create or replace function public.super_admin_dashboard_counts()
returns json
language sql
stable
security invoker
set search_path = public
as $$
  select json_build_object(
    'activeStudents', (
      select count(*)::integer
      from public.student_profiles
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'activeFaculty', (
      select count(*)::integer
      from public.faculty_profiles
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'activeProgrammes', (
      select count(*)::integer
      from public.programmes
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'activeEnrolments', (
      select count(*)::integer
      from public.student_academic_enrolments
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'activeAssignments', (
      select count(*)::integer
      from public.faculty_assignments
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'studentsWithoutEnrolment', public.count_active_students_without_enrolment(),
    'pendingImportMappings', (
      select count(*)::integer
      from public.import_job_rows r
      join public.import_jobs j on j.id = r.job_id
      where j.institution_id = public.current_app_user_institution_id()
        and j.type = 'STUDENT'
        and r.academic_mapping_status in ('NONE', 'PENDING')
        and nullif(r.normalized_payload->'pendingAcademicMapping'->>'programmeId', '') is not null
        and nullif(r.normalized_payload->'pendingAcademicMapping'->>'batchId', '') is not null
        and nullif(r.normalized_payload->'pendingAcademicMapping'->>'semesterId', '') is not null
        and nullif(r.normalized_payload->'pendingAcademicMapping'->>'sectionId', '') is not null
    ),
    'batches', (
      select count(*)::integer
      from public.batches
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'semesters', (
      select count(*)::integer
      from public.semesters
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'sections', (
      select count(*)::integer
      from public.sections
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    ),
    'subjects', (
      select count(*)::integer
      from public.subjects
      where institution_id = public.current_app_user_institution_id()
        and status = 'ACTIVE'
    )
  );
$$;

revoke all on function public.super_admin_dashboard_counts() from public, anon;
grant execute on function public.super_admin_dashboard_counts() to authenticated;

comment on function public.super_admin_dashboard_counts() is
  'SECURITY INVOKER. Super Admin dashboard aggregates. RLS applies. No timetable/attendance/marks fields.';

-- Coordinator dashboard aggregates. SECURITY INVOKER: coordinator_has_scope RLS
-- on enrolments/assignments automatically excludes out-of-scope programmes.
create or replace function public.coordinator_dashboard_counts()
returns json
language sql
stable
security invoker
set search_path = public
as $$
  select json_build_object(
    'studentsInScope', (
      select count(*)::integer
      from public.student_academic_enrolments
      where status = 'ACTIVE'
    ),
    'assignmentsInScope', (
      select count(*)::integer
      from public.faculty_assignments
      where status = 'ACTIVE'
    ),
    'facultyTeachingInScope', (
      select count(distinct faculty_profile_id)::integer
      from public.faculty_assignments
      where status = 'ACTIVE'
    ),
    'sectionsInScope', (
      select count(distinct section_id)::integer
      from (
        select section_id from public.faculty_assignments where status = 'ACTIVE'
        union
        select section_id from public.student_academic_enrolments where status = 'ACTIVE'
      ) scoped_sections
    ),
    'subjectsAssignedInScope', (
      select count(distinct subject_id)::integer
      from public.faculty_assignments
      where status = 'ACTIVE'
    )
  );
$$;

revoke all on function public.coordinator_dashboard_counts() from public, anon;
grant execute on function public.coordinator_dashboard_counts() to authenticated;

comment on function public.coordinator_dashboard_counts() is
  'SECURITY INVOKER. Coordinator aggregates. RLS via coordinator_has_scope. Do not call when the coordinator has no scope.';
