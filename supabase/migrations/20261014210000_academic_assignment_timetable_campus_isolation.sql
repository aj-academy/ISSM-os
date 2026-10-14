-- Academics admin campus isolation for faculty assignments and timetable entries.
-- 20260917180000 rewrote is_super_admin() to is_academic_admin() on these
-- policies. That permissive branch has only an institution check, so an
-- Academics module admin can read and write every assignment and timetable
-- row in the institution.
-- Assignment campus is sections.campus_id through faculty_assignments.section_id.
-- Timetable campus is that same section through timetable_entries.faculty_assignment_id.
-- operational_row_campus_visible keeps Global Super Admin institution-wide
-- without a user_campus_access row, and limits a module admin to the single
-- ACTIVE user_campus_access campus. The check goes through
-- academic_enrolment_section_campus_visible, which is security definer.
-- A policy subquery on sections recurses: sections_select_linked reads
-- faculty_assignments. Coordinator, faculty, and student branches are unchanged.
-- Neither table gains a campus_id column.

drop policy if exists faculty_assignments_select on public.faculty_assignments;
create policy faculty_assignments_select
on public.faculty_assignments
for select
to authenticated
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

drop policy if exists faculty_assignments_insert on public.faculty_assignments;
create policy faculty_assignments_insert
on public.faculty_assignments
for insert
to authenticated
with check (
  (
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

drop policy if exists faculty_assignments_update on public.faculty_assignments;
create policy faculty_assignments_update
on public.faculty_assignments
for update
to authenticated
using (
  (
    public.is_academic_admin()
    and institution_id = public.current_app_user_institution_id()
    and public.academic_enrolment_section_campus_visible(section_id)
  )
  or (
    public.is_faculty_coordinator()
    and institution_id = public.current_app_user_institution_id()
    and public.coordinator_has_scope(programme_id, batch_id, semester_id, section_id)
  )
)
with check (
  (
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

drop policy if exists timetable_entries_select on public.timetable_entries;
create policy timetable_entries_select
on public.timetable_entries
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible((
        select assignment.section_id
        from public.faculty_assignments assignment
        where assignment.id = faculty_assignment_id
      ))
    )
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
    or (
      status = 'PUBLISHED'
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and a.faculty_profile_id = public.current_faculty_profile_id()
      )
    )
    or (
      status = 'PUBLISHED'
      and public.student_can_see_timetable_assignment(faculty_assignment_id)
    )
  )
);

drop policy if exists timetable_entries_insert on public.timetable_entries;
create policy timetable_entries_insert
on public.timetable_entries
for insert
to authenticated
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible((
        select assignment.section_id
        from public.faculty_assignments assignment
        where assignment.id = faculty_assignment_id
      ))
    )
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);

drop policy if exists timetable_entries_update on public.timetable_entries;
create policy timetable_entries_update
on public.timetable_entries
for update
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible((
        select assignment.section_id
        from public.faculty_assignments assignment
        where assignment.id = faculty_assignment_id
      ))
    )
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
)
with check (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible((
        select assignment.section_id
        from public.faculty_assignments assignment
        where assignment.id = faculty_assignment_id
      ))
    )
    or (
      public.is_faculty_coordinator()
      and exists (
        select 1
        from public.faculty_assignments a
        where a.id = faculty_assignment_id
          and public.coordinator_has_scope(a.programme_id, a.batch_id, a.semester_id, a.section_id)
      )
    )
  )
);

comment on policy faculty_assignments_select on public.faculty_assignments is
  'Own faculty assignment, coordinator scope, or academics admin only when the section campus is visible. Global Super Admin remains institution-wide through operational_row_campus_visible.';

comment on policy timetable_entries_select on public.timetable_entries is
  'Academics admin timetable reads follow the assignment section campus. Coordinator, faculty, and student branches are unchanged.';
