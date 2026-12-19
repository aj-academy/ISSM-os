-- =============================================================================
-- ISSM-OS — Rollback for 20261210130000_academics_multi_campus_rls_and_overview_rpc.sql
-- Developer: NIKHILESH
-- Targets QA (wfjfqrhrvfxhtehipnwv) only. NEVER run against Production without approval.
-- Preserves the five already-optimized student_profiles SELECT policies from
-- 20261210130000 (matching QA's pre-existing InitPlan-optimized state), while
-- restoring exact prior RLS policies for:
--   - student_academic_enrolments (20261014180000 / 20261026120000)
--   - faculty_assignments (20261014210000)
-- and dropping public.campus_dashboard_overview_counts(uuid) and the 4 partial indexes.
-- =============================================================================

drop function if exists public.campus_dashboard_overview_counts(uuid);

-- Preserve the five InitPlan-optimized student_profiles SELECT policies
drop policy if exists student_profiles_select_academic_admin on public.student_profiles;
create policy student_profiles_select_academic_admin
on public.student_profiles for select to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists student_profiles_select_own_or_super_admin on public.student_profiles;
create policy student_profiles_select_own_or_super_admin
on public.student_profiles for select to authenticated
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
on public.student_profiles for select to authenticated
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
on public.student_profiles for select to authenticated
using (
  (select public.current_faculty_profile_id()) is not null
  and public.faculty_can_access_student(id)
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists student_profiles_select_class_teacher on public.student_profiles;
create policy student_profiles_select_class_teacher
on public.student_profiles for select to authenticated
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

-- Rollback student_academic_enrolments policies
drop policy if exists student_academic_enrolments_select on public.student_academic_enrolments;
create policy student_academic_enrolments_select
on public.student_academic_enrolments for select to authenticated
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

drop policy if exists student_academic_enrolments_select_class_teacher
  on public.student_academic_enrolments;
create policy student_academic_enrolments_select_class_teacher
on public.student_academic_enrolments for select to authenticated
using (
  public.current_app_user_is_active()
  and status = 'ACTIVE'
  and institution_id = public.current_app_user_institution_id()
  and public.faculty_is_current_class_teacher(programme_id, batch_id, semester_id, section_id)
);

-- Rollback faculty_assignments policy
drop policy if exists faculty_assignments_select on public.faculty_assignments;
create policy faculty_assignments_select
on public.faculty_assignments for select to authenticated
using (
  faculty_profile_id = public.current_faculty_profile_id()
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
);

-- Drop partial indexes (transaction-safe; add CONCURRENTLY only if executing
-- each statement individually outside a transaction block).
drop index if exists public.idx_student_profiles_active_inst_campus_id;
drop index if exists public.idx_enrolments_active_inst_section;
drop index if exists public.idx_faculty_assignments_active_inst_section;
drop index if exists public.idx_user_campus_access_active_inst_campus_user;
