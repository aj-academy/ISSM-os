-- =============================================================================
-- ISSM-OS — Academics Multi-Campus RLS InitPlan, Partial Indexes & Overview RPC
-- Developer: NIKHILESH
-- Version: 20261210130000
-- Depends on:
--   - 20261209120000_user_campus_multi_membership.sql
--   - 20261210120000_placements_multi_campus_membership.sql
-- Target: QA (wfjfqrhrvfxhtehipnwv) — Production requires explicit approval.
--
-- Preserves:
--   - All RESTRICTIVE data_class (REAL/TEST) isolation policies
--   - All institution, role, campus membership, coordinator scope, and CT checks
--   - All SECURITY INVOKER boundaries (no new SECURITY DEFINER table bypasses)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. MINIMAL PARTIAL COVERING INDEXES (TRANSACTION-SAFE)
--    Supabase migrations execute inside a transaction block where CONCURRENTLY
--    is forbidden (SQLSTATE 25001). On large Production tables, operators may
--    optionally pre-create these exact 4 index names CONCURRENTLY outside a
--    transaction block beforehand so `IF NOT EXISTS` is an instant no-op.
-- ---------------------------------------------------------------------------
create index if not exists idx_student_profiles_active_inst_campus_id
  on public.student_profiles (institution_id, current_campus_id, id)
  where status = 'ACTIVE';

create index if not exists idx_enrolments_active_inst_section
  on public.student_academic_enrolments (institution_id, section_id)
  where status = 'ACTIVE';

create index if not exists idx_faculty_assignments_active_inst_section
  on public.faculty_assignments (institution_id, section_id)
  where status = 'ACTIVE';

create index if not exists idx_user_campus_access_active_inst_campus_user
  on public.user_campus_access (institution_id, campus_id, user_id)
  where status = 'ACTIVE';

-- ---------------------------------------------------------------------------
-- 2. INITPLAN RLS REWRITES (EQUIVALENT SEMANTICS; SKIP SUBQUERIES PER ROLE)
-- ---------------------------------------------------------------------------

-- 2A. student_profiles SELECT policies
drop policy if exists student_profiles_select_academic_admin on public.student_profiles;
create policy student_profiles_select_academic_admin
on public.student_profiles
for select
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists student_profiles_select_own_or_super_admin on public.student_profiles;
create policy student_profiles_select_own_or_super_admin
on public.student_profiles
for select
to authenticated
using (
  (
    user_id = (select auth.uid())
    and (select public.current_app_user_is_active())
  )
  or (
    (select public.is_super_admin())
    and institution_id = (select public.current_app_user_institution_id())
    and public.operational_row_campus_visible(current_campus_id)
  )
);

drop policy if exists student_profiles_select_coordinator_scoped on public.student_profiles;
create policy student_profiles_select_coordinator_scoped
on public.student_profiles
for select
to authenticated
using (
  (select public.is_faculty_coordinator())
  and institution_id = (select public.current_app_user_institution_id())
  and public.operational_row_campus_visible(current_campus_id)
  and exists (
    select 1
    from public.student_academic_enrolments enrolment
    where enrolment.student_profile_id = student_profiles.id
      and public.coordinator_has_scope(
        enrolment.programme_id,
        enrolment.batch_id,
        enrolment.semester_id,
        enrolment.section_id
      )
  )
);

drop policy if exists student_profiles_select_faculty_mapped on public.student_profiles;
create policy student_profiles_select_faculty_mapped
on public.student_profiles
for select
to authenticated
using (
  (select public.current_faculty_profile_id()) is not null
  and public.faculty_can_access_student(id)
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists student_profiles_select_class_teacher on public.student_profiles;
create policy student_profiles_select_class_teacher
on public.student_profiles
for select
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.current_faculty_profile_id()) is not null
  and exists (
    select 1
    from public.student_academic_enrolments enrolment
    where enrolment.student_profile_id = student_profiles.id
      and enrolment.institution_id = student_profiles.institution_id
      and enrolment.status = 'ACTIVE'
      and public.faculty_is_current_class_teacher(
        enrolment.programme_id,
        enrolment.batch_id,
        enrolment.semester_id,
        enrolment.section_id
      )
  )
);

-- 2B. student_academic_enrolments SELECT policies
drop policy if exists student_academic_enrolments_select on public.student_academic_enrolments;
create policy student_academic_enrolments_select
on public.student_academic_enrolments
for select
to authenticated
using (
  (
    (select public.current_student_profile_id()) is not null
    and student_profile_id = (select public.current_student_profile_id())
  )
  or (
    (select public.is_academic_admin())
    and institution_id = (select public.current_app_user_institution_id())
    and public.academic_enrolment_section_campus_visible(section_id)
  )
  or (
    (select public.is_faculty_coordinator())
    and institution_id = (select public.current_app_user_institution_id())
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
  or (
    (select public.current_faculty_profile_id()) is not null
    and public.faculty_can_access_student(student_profile_id)
  )
);

drop policy if exists student_academic_enrolments_select_class_teacher
  on public.student_academic_enrolments;
create policy student_academic_enrolments_select_class_teacher
on public.student_academic_enrolments
for select
to authenticated
using (
  (select public.current_app_user_is_active())
  and status = 'ACTIVE'
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.current_faculty_profile_id()) is not null
  and public.faculty_is_current_class_teacher(programme_id, batch_id, semester_id, section_id)
);

-- 2C. faculty_assignments SELECT policy
drop policy if exists faculty_assignments_select on public.faculty_assignments;
create policy faculty_assignments_select
on public.faculty_assignments
for select
to authenticated
using (
  (
    (select public.current_faculty_profile_id()) is not null
    and faculty_profile_id = (select public.current_faculty_profile_id())
  )
  or (
    (select public.is_academic_admin())
    and institution_id = (select public.current_app_user_institution_id())
    and public.academic_enrolment_section_campus_visible(section_id)
  )
  or (
    (select public.is_faculty_coordinator())
    and institution_id = (select public.current_app_user_institution_id())
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
);

-- ---------------------------------------------------------------------------
-- 3. SINGLE-RTT CAMPUS DASHBOARD OVERVIEW RPC (SECURITY INVOKER, FULL RLS)
-- ---------------------------------------------------------------------------
create or replace function public.campus_dashboard_overview_counts(p_campus_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_inst_id uuid := public.current_app_user_institution_id();
  v_students bigint := 0;
  v_faculty bigint := 0;
  v_enrolments bigint := 0;
begin
  if not public.current_app_user_is_active()
     or v_inst_id is null
     or p_campus_id is null
     or not public.operational_row_campus_visible(p_campus_id) then
    return jsonb_build_object(
      'activeStudents', 0,
      'activeFaculty', 0,
      'activeEnrolments', 0
    );
  end if;

  select count(*)::bigint
  into v_students
  from public.student_profiles sp
  where sp.institution_id = v_inst_id
    and sp.current_campus_id = p_campus_id
    and sp.status = 'ACTIVE';

  select count(distinct fp.user_id)::bigint
  into v_faculty
  from public.faculty_profiles fp
  join public.user_campus_access uca
    on uca.user_id = fp.user_id
   and uca.institution_id = fp.institution_id
  where fp.institution_id = v_inst_id
    and fp.status = 'ACTIVE'
    and uca.campus_id = p_campus_id
    and uca.status = 'ACTIVE'
    and (uca.effective_from is null or uca.effective_from <= now())
    and (uca.effective_to is null or uca.effective_to > now());

  select count(*)::bigint
  into v_enrolments
  from public.student_academic_enrolments sae
  join public.sections sec
    on sec.id = sae.section_id
  where sae.institution_id = v_inst_id
    and sae.status = 'ACTIVE'
    and sec.campus_id = p_campus_id;

  return jsonb_build_object(
    'activeStudents', v_students,
    'activeFaculty', v_faculty,
    'activeEnrolments', v_enrolments
  );
end;
$$;

revoke all on function public.campus_dashboard_overview_counts(uuid) from public, anon;
grant execute on function public.campus_dashboard_overview_counts(uuid) to authenticated;

comment on function public.campus_dashboard_overview_counts(uuid) is
  'Returns campus-scoped active student, effective faculty, and active enrolment counts in one SECURITY INVOKER round-trip under live RLS and data_class isolation.';
