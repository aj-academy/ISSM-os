-- =============================================================================
-- PR #261 QA-ONLY follow-up: Class Teacher select scope (tightened)
-- Source: supabase/migrations/20261031120000_academic_attendance_class_teacher_select_scope.sql
-- Target: wfjfqrhrvfxhtehipnwv ONLY. Production ulfpefapjpglqrqbmgxp FORBIDDEN.
-- Body SHA-256 (LF): f1969c749cb3a7f99ada26b9df889072cbf9e37c543939275bdb950707ceeb60
-- Apply in QA SQL Editor as one script after owner approval.
-- Does not replay E5 20261026120000.
-- =============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
lock table supabase_migrations.schema_migrations in share row exclusive mode;

do $guard$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261031120000') then
    raise exception 'CT_SELECT_SCOPE_ALREADY_APPLIED';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261026120000') then
    raise exception 'E5_REQUIRED_FIRST';
  end if;
  if to_regclass('public.section_class_teacher_assignments') is null then
    raise exception 'MISSING section_class_teacher_assignments';
  end if;
  if to_regprocedure('public.academic_enrolment_section_campus_visible(uuid)') is null then
    raise exception 'MISSING academic_enrolment_section_campus_visible';
  end if;
  if to_regprocedure('public.coordinator_has_scope(uuid,uuid,uuid,uuid)') is null then
    raise exception 'MISSING coordinator_has_scope';
  end if;
end;
$guard$;

-- Class Teacher attendance select scope.
-- Class-teacher-only faculty (no subject faculty_assignments) could not read
-- their own section_class_teacher_assignments rows: the prior SELECT policy
-- required an EXISTS on public.sections, and sections_select_linked only linked
-- through faculty_assignments. The morning/afternoon attendance list then
-- returned zero sections. PERIOD_WISE remains subject-assignment based.
-- Does not weaken cross-institution isolation. Campus checks stay in force.
-- Ordinary campus FACULTY must not enumerate other teachers' class-teacher rows.

create or replace function public.class_teacher_section_in_coordinator_scope(p_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sections section
    join public.batches batch on batch.id = section.batch_id
    where section.id = p_section_id
      and public.coordinator_has_scope(
        batch.programme_id,
        section.batch_id,
        section.semester_id,
        section.id
      )
  );
$$;

comment on function public.class_teacher_section_in_coordinator_scope(uuid) is
  'SECURITY DEFINER. True when the signed-in faculty coordinator has academic scope for the section. Used by class-teacher assignment SELECT only.';

revoke all on function public.class_teacher_section_in_coordinator_scope(uuid) from public, anon;
grant execute on function public.class_teacher_section_in_coordinator_scope(uuid) to authenticated;

drop policy if exists section_class_teacher_assignments_select
  on public.section_class_teacher_assignments;
create policy section_class_teacher_assignments_select
on public.section_class_teacher_assignments
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      faculty_user_id = auth.uid()
      and public.academic_enrolment_section_campus_visible(section_id)
    )
    or exists (
      select 1
      from public.student_academic_enrolments enrolment
      where enrolment.section_id = section_class_teacher_assignments.section_id
        and enrolment.student_profile_id = public.current_student_profile_id()
        and enrolment.status = 'ACTIVE'
    )
    or (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible(section_id)
    )
    or (
      public.is_faculty_coordinator()
      and public.academic_enrolment_section_campus_visible(section_id)
      and public.class_teacher_section_in_coordinator_scope(section_id)
    )
  )
);

comment on policy section_class_teacher_assignments_select on public.section_class_teacher_assignments is
  'Own class-teacher rows (campus-visible); enrolled students; campus-scoped academics admin; coordinators only inside coordinator_has_scope. Ordinary FACULTY cannot enumerate other teachers'' assignments. Does not grant PERIOD_WISE.';

drop policy if exists sections_select_linked on public.sections;
create policy sections_select_linked
on public.sections
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments enrolment
    where enrolment.section_id = sections.id
      and enrolment.student_profile_id = public.current_student_profile_id()
  )
  or (
    exists (
      select 1 from public.faculty_assignments assignment
      where assignment.section_id = sections.id
        and assignment.faculty_profile_id = public.current_faculty_profile_id()
    )
    and public.operational_row_campus_visible(campus_id)
  )
  or (
    exists (
      select 1
      from public.section_class_teacher_assignments assignment
      where assignment.section_id = sections.id
        and assignment.faculty_user_id = auth.uid()
        and assignment.status = 'ACTIVE'
        and assignment.institution_id = sections.institution_id
    )
    and public.operational_row_campus_visible(campus_id)
  )
);

comment on policy sections_select_linked on public.sections is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher assignment on a campus-visible section.';

drop policy if exists batches_select_linked on public.batches;
create policy batches_select_linked
on public.batches
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments enrolment
    where enrolment.batch_id = batches.id
      and enrolment.student_profile_id = public.current_student_profile_id()
  )
  or (
    exists (
      select 1 from public.faculty_assignments assignment
      where assignment.batch_id = batches.id
        and assignment.faculty_profile_id = public.current_faculty_profile_id()
    )
    and public.operational_row_campus_visible(campus_id)
  )
  or (
    exists (
      select 1
      from public.section_class_teacher_assignments assignment
      join public.sections section on section.id = assignment.section_id
      where section.batch_id = batches.id
        and assignment.faculty_user_id = auth.uid()
        and assignment.status = 'ACTIVE'
        and assignment.institution_id = batches.institution_id
    )
    and public.operational_row_campus_visible(campus_id)
  )
);

comment on policy batches_select_linked on public.batches is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section on a campus-visible batch.';

drop policy if exists programmes_select_linked on public.programmes;
create policy programmes_select_linked
on public.programmes
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.programme_id = programmes.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.programme_id = programmes.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
  or exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section on section.id = assignment.section_id
    join public.batches batch on batch.id = section.batch_id
    where batch.programme_id = programmes.id
      and assignment.faculty_user_id = auth.uid()
      and assignment.status = 'ACTIVE'
      and assignment.institution_id = programmes.institution_id
  )
);

comment on policy programmes_select_linked on public.programmes is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section under the programme.';

drop policy if exists semesters_select_linked on public.semesters;
create policy semesters_select_linked
on public.semesters
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.semester_id = semesters.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.semester_id = semesters.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
  or exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section on section.id = assignment.section_id
    where section.semester_id = semesters.id
      and assignment.faculty_user_id = auth.uid()
      and assignment.status = 'ACTIVE'
      and assignment.institution_id = semesters.institution_id
  )
);

comment on policy semesters_select_linked on public.semesters is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section for the semester.';

insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
values (
  '20261031120000',
  'academic_attendance_class_teacher_select_scope',
  array[$issm_ct_scope_20261031120000$-- Class Teacher attendance select scope.
-- Class-teacher-only faculty (no subject faculty_assignments) could not read
-- their own section_class_teacher_assignments rows: the prior SELECT policy
-- required an EXISTS on public.sections, and sections_select_linked only linked
-- through faculty_assignments. The morning/afternoon attendance list then
-- returned zero sections. PERIOD_WISE remains subject-assignment based.
-- Does not weaken cross-institution isolation. Campus checks stay in force.
-- Ordinary campus FACULTY must not enumerate other teachers' class-teacher rows.

create or replace function public.class_teacher_section_in_coordinator_scope(p_section_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.sections section
    join public.batches batch on batch.id = section.batch_id
    where section.id = p_section_id
      and public.coordinator_has_scope(
        batch.programme_id,
        section.batch_id,
        section.semester_id,
        section.id
      )
  );
$$;

comment on function public.class_teacher_section_in_coordinator_scope(uuid) is
  'SECURITY DEFINER. True when the signed-in faculty coordinator has academic scope for the section. Used by class-teacher assignment SELECT only.';

revoke all on function public.class_teacher_section_in_coordinator_scope(uuid) from public, anon;
grant execute on function public.class_teacher_section_in_coordinator_scope(uuid) to authenticated;

drop policy if exists section_class_teacher_assignments_select
  on public.section_class_teacher_assignments;
create policy section_class_teacher_assignments_select
on public.section_class_teacher_assignments
for select
to authenticated
using (
  institution_id = public.current_app_user_institution_id()
  and public.current_app_user_is_active()
  and (
    (
      faculty_user_id = auth.uid()
      and public.academic_enrolment_section_campus_visible(section_id)
    )
    or exists (
      select 1
      from public.student_academic_enrolments enrolment
      where enrolment.section_id = section_class_teacher_assignments.section_id
        and enrolment.student_profile_id = public.current_student_profile_id()
        and enrolment.status = 'ACTIVE'
    )
    or (
      public.is_academic_admin()
      and public.academic_enrolment_section_campus_visible(section_id)
    )
    or (
      public.is_faculty_coordinator()
      and public.academic_enrolment_section_campus_visible(section_id)
      and public.class_teacher_section_in_coordinator_scope(section_id)
    )
  )
);

comment on policy section_class_teacher_assignments_select on public.section_class_teacher_assignments is
  'Own class-teacher rows (campus-visible); enrolled students; campus-scoped academics admin; coordinators only inside coordinator_has_scope. Ordinary FACULTY cannot enumerate other teachers'' assignments. Does not grant PERIOD_WISE.';

drop policy if exists sections_select_linked on public.sections;
create policy sections_select_linked
on public.sections
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments enrolment
    where enrolment.section_id = sections.id
      and enrolment.student_profile_id = public.current_student_profile_id()
  )
  or (
    exists (
      select 1 from public.faculty_assignments assignment
      where assignment.section_id = sections.id
        and assignment.faculty_profile_id = public.current_faculty_profile_id()
    )
    and public.operational_row_campus_visible(campus_id)
  )
  or (
    exists (
      select 1
      from public.section_class_teacher_assignments assignment
      where assignment.section_id = sections.id
        and assignment.faculty_user_id = auth.uid()
        and assignment.status = 'ACTIVE'
        and assignment.institution_id = sections.institution_id
    )
    and public.operational_row_campus_visible(campus_id)
  )
);

comment on policy sections_select_linked on public.sections is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher assignment on a campus-visible section.';

drop policy if exists batches_select_linked on public.batches;
create policy batches_select_linked
on public.batches
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments enrolment
    where enrolment.batch_id = batches.id
      and enrolment.student_profile_id = public.current_student_profile_id()
  )
  or (
    exists (
      select 1 from public.faculty_assignments assignment
      where assignment.batch_id = batches.id
        and assignment.faculty_profile_id = public.current_faculty_profile_id()
    )
    and public.operational_row_campus_visible(campus_id)
  )
  or (
    exists (
      select 1
      from public.section_class_teacher_assignments assignment
      join public.sections section on section.id = assignment.section_id
      where section.batch_id = batches.id
        and assignment.faculty_user_id = auth.uid()
        and assignment.status = 'ACTIVE'
        and assignment.institution_id = batches.institution_id
    )
    and public.operational_row_campus_visible(campus_id)
  )
);

comment on policy batches_select_linked on public.batches is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section on a campus-visible batch.';

drop policy if exists programmes_select_linked on public.programmes;
create policy programmes_select_linked
on public.programmes
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.programme_id = programmes.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.programme_id = programmes.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
  or exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section on section.id = assignment.section_id
    join public.batches batch on batch.id = section.batch_id
    where batch.programme_id = programmes.id
      and assignment.faculty_user_id = auth.uid()
      and assignment.status = 'ACTIVE'
      and assignment.institution_id = programmes.institution_id
  )
);

comment on policy programmes_select_linked on public.programmes is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section under the programme.';

drop policy if exists semesters_select_linked on public.semesters;
create policy semesters_select_linked
on public.semesters
for select
to authenticated
using (
  exists (
    select 1 from public.student_academic_enrolments e
    where e.semester_id = semesters.id
      and e.student_profile_id = public.current_student_profile_id()
  )
  or exists (
    select 1 from public.faculty_assignments a
    where a.semester_id = semesters.id
      and a.faculty_profile_id = public.current_faculty_profile_id()
  )
  or exists (
    select 1
    from public.section_class_teacher_assignments assignment
    join public.sections section on section.id = assignment.section_id
    where section.semester_id = semesters.id
      and assignment.faculty_user_id = auth.uid()
      and assignment.status = 'ACTIVE'
      and assignment.institution_id = semesters.institution_id
  )
);

comment on policy semesters_select_linked on public.semesters is
  'Student enrolment, subject faculty assignment, or ACTIVE class-teacher section for the semester.';
$issm_ct_scope_20261031120000$]::text[],
  current_user
);

do $assert$
declare
  v_name text;
  v_card integer;
  v_sha text;
begin
  if not exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261031120000'
  ) then
    raise exception 'CT_SELECT_SCOPE_LEDGER_MISSING';
  end if;
  select name, cardinality(statements)
  into v_name, v_card
  from supabase_migrations.schema_migrations
  where version = '20261031120000';
  if v_name is distinct from 'academic_attendance_class_teacher_select_scope' then
    raise exception 'CT_SELECT_SCOPE_NAME_MISMATCH';
  end if;
  if v_card is distinct from 1 then
    raise exception 'CT_SELECT_SCOPE_STATEMENTS_CARDINALITY';
  end if;
  select encode(
    extensions.digest(convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'), 'sha256'),
    'hex'
  )
  into v_sha
  from supabase_migrations.schema_migrations
  where version = '20261031120000';
  if v_sha is distinct from 'f1969c749cb3a7f99ada26b9df889072cbf9e37c543939275bdb950707ceeb60' then
    raise exception 'CT_SELECT_SCOPE_BODY_SHA_MISMATCH got=%', v_sha;
  end if;
  if to_regprocedure('public.class_teacher_section_in_coordinator_scope(uuid)') is null then
    raise exception 'CT_SELECT_SCOPE_FN_MISSING';
  end if;
end;
$assert$;

commit;
