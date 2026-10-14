-- Academics MODULE_ADMIN campus-scoped read for class identity and for
-- attendance sessions, assessments, and marks.
--
-- Security-definer academics RPCs already authorize is_academic_admin() and
-- then call assert_current_app_user_campus_access / operational campus checks.
-- Direct authenticated selects did not. Campus migration 20261013120000
-- recreated student_profiles, batches, and sections SELECT policies with
-- is_super_admin() or coordinator/faculty, so a non-GSA Academics MODULE_ADMIN
-- received empty embeds and empty rosters.
--
-- This grants that admin the same campus-scoped SELECT. It does not grant
-- writes. It does not treat awarding_university_id as a campus. NULL campus
-- rows stay hidden from campus staff via operational_row_campus_visible.
-- Global Super Admin remains institution-wide because that helper returns
-- true for is_global_super_admin(), including NULL campus rows.

create or replace function public.academic_enrolment_section_campus_visible(p_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select public.operational_row_campus_visible(section.campus_id)
      from public.sections section
      where section.id = p_section_id
    ),
    false
  );
$$;

comment on function public.academic_enrolment_section_campus_visible(uuid) is
  'True when the enrolment section campus is visible to the caller. Reads sections.campus_id only. Awarding university is not a campus. Missing section fails closed.';

revoke all on function public.academic_enrolment_section_campus_visible(uuid) from public, anon;
grant execute on function public.academic_enrolment_section_campus_visible(uuid) to authenticated;

drop policy if exists student_profiles_select_academic_admin on public.student_profiles;
create policy student_profiles_select_academic_admin
on public.student_profiles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.operational_row_campus_visible(current_campus_id)
);

comment on policy student_profiles_select_academic_admin on public.student_profiles is
  'Academics MODULE_ADMIN and GSA read. Campus staff only see current_campus_id they can access. Not an awarding university.';

drop policy if exists batches_select_academic_admin on public.batches;
create policy batches_select_academic_admin
on public.batches
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.operational_row_campus_visible(campus_id)
);

comment on policy batches_select_academic_admin on public.batches is
  'Academics MODULE_ADMIN and GSA read. Campus staff only see batches.campus_id they can access.';

drop policy if exists sections_select_academic_admin on public.sections;
create policy sections_select_academic_admin
on public.sections
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.operational_row_campus_visible(campus_id)
);

comment on policy sections_select_academic_admin on public.sections is
  'Academics MODULE_ADMIN and GSA read. Campus staff only see sections.campus_id they can access.';

-- Replace the enrolment SELECT so the academic-admin branch is campus-scoped.
-- The previous admin branch was institution-wide (is_super_admin, later
-- rewritten to is_academic_admin) and had no campus predicate. Student,
-- coordinator, and faculty branches stay as they were.
drop policy if exists student_academic_enrolments_select on public.student_academic_enrolments;
create policy student_academic_enrolments_select
on public.student_academic_enrolments
for select
to authenticated
using (
  student_profile_id = public.current_student_profile_id()
  or (
    public.is_academic_admin()
    and institution_id = public.current_app_user_institution_id()
    and public.academic_enrolment_section_campus_visible(section_id)
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
  or public.faculty_can_access_student(student_profile_id)
);

comment on policy student_academic_enrolments_select on public.student_academic_enrolments is
  'Academic admin reads are limited to the section campus. Awarding university is not consulted.';

-- Marks rows have no section_id. Resolve campus from the parent assessment
-- section, bypassing assessment RLS so this check cannot recurse. Still
-- sections.campus_id only.
create or replace function public.academic_assessment_section_campus_visible(p_assessment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select public.academic_enrolment_section_campus_visible(assessment.section_id)
      from public.academic_assessments assessment
      where assessment.id = p_assessment_id
    ),
    false
  );
$$;

comment on function public.academic_assessment_section_campus_visible(uuid) is
  'True when the assessment section campus is visible to the caller. Reads academic_assessments.section_id then sections.campus_id. Awarding university is not a campus. Missing assessment fails closed.';

revoke all on function public.academic_assessment_section_campus_visible(uuid) from public, anon;
grant execute on function public.academic_assessment_section_campus_visible(uuid) to authenticated;

-- Admin SELECT only. Coordinator, faculty, and student policies are unchanged.
-- is_academic_admin() is true for GSA; operational_row_campus_visible is
-- institution-wide for GSA, including NULL campus. Campus staff do not see
-- NULL campus sections.
drop policy if exists academic_attendance_sessions_select_admin on public.academic_attendance_sessions;
create policy academic_attendance_sessions_select_admin
on public.academic_attendance_sessions
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.academic_enrolment_section_campus_visible(section_id)
);

comment on policy academic_attendance_sessions_select_admin on public.academic_attendance_sessions is
  'Academics MODULE_ADMIN read is limited to the session section campus. GSA stays institution-wide.';

drop policy if exists academic_assessments_select_admin on public.academic_assessments;
create policy academic_assessments_select_admin
on public.academic_assessments
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.academic_enrolment_section_campus_visible(section_id)
);

comment on policy academic_assessments_select_admin on public.academic_assessments is
  'Academics MODULE_ADMIN read is limited to the assessment section campus. GSA stays institution-wide.';

drop policy if exists academic_assessment_marks_select_admin on public.academic_assessment_marks;
create policy academic_assessment_marks_select_admin
on public.academic_assessment_marks
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and public.academic_assessment_section_campus_visible(assessment_id)
);

comment on policy academic_assessment_marks_select_admin on public.academic_assessment_marks is
  'Academics MODULE_ADMIN read follows the parent assessment section campus. GSA stays institution-wide.';
