-- ISSM College OS — Campus-scoped Academic Setup recoverable archival with preserved historical attendance
-- Migration: 20261221170000_academic_setup_preserve_attendance_on_archive.sql
--
-- Scope:
--   1. soft_delete_academic_setup_record: allows campus-scoped recoverable archival when
--      historical academic_attendance_sessions reference the programme/batch/semester/section/subject.
--      Historical attendance is NEVER updated or deleted; preserved counts are returned.
--      All existing authorization, campus membership, enrolment, active faculty, class teacher,
--      assessment, teaching material, timetable, house, and admission guards remain in force.
--   2. restore_academic_setup_record: recovers the archived setup record AND its campus-archived
--      related setup records on p_campus_id only (respecting parent availability and uniqueness).
--   3. preview_academic_setup_delete_impact: returns exact database-derived campus-scoped counts
--      (willArchive, preserved attendance sessions, blockers, canDelete) before deletion.
--   4. prevent_attendance_session_on_archived_setup trigger: blocks creating NEW attendance
--      sessions against archived batches/sections or campus-hidden setup masters while leaving
--      all historical attendance sessions intact and readable in reports.

begin;

create or replace function public.soft_delete_academic_setup_record(
  p_entity text,
  p_id uuid,
  p_campus_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entity text := upper(btrim(coalesce(p_entity, '')));
  v_institution_id uuid := public.current_app_user_institution_id();
  v_name text;
  v_campus_id uuid;
  v_count integer;
  v_attendance_count integer := 0;
  v_child_id uuid;
  v_deleted_at timestamptz;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_campus uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'SETUP_DELETE_FORBIDDEN';
  end if;
  if not public.is_academic_admin() then
    raise exception 'SETUP_DELETE_FORBIDDEN';
  end if;
  if p_id is null then
    raise exception 'SETUP_DELETE_NOT_FOUND';
  end if;
  v_campus := public.assert_academic_setup_target_campus(p_campus_id);

  if v_entity in ('PROGRAMME', 'PROGRAMMES') then
    v_entity := 'PROGRAMME';
  elsif v_entity in ('ACADEMIC_YEAR', 'ACADEMIC-YEARS', 'ACADEMIC_YEARS', 'YEAR') then
    v_entity := 'ACADEMIC_YEAR';
  elsif v_entity in ('BATCH', 'BATCHES', 'COHORT', 'COHORTS') then
    v_entity := 'BATCH';
  elsif v_entity in ('SEMESTER', 'SEMESTERS') then
    v_entity := 'SEMESTER';
  elsif v_entity in ('SECTION', 'SECTIONS') then
    v_entity := 'SECTION';
  elsif v_entity in ('SUBJECT', 'SUBJECTS') then
    v_entity := 'SUBJECT';
  elsif v_entity in ('SPECIALIZATION', 'SPECIALIZATIONS') then
    v_entity := 'SPECIALIZATION';
  elsif v_entity in ('HOUSE', 'HOUSES', 'ACADEMIC_HOUSE', 'ACADEMIC_HOUSES') then
    v_entity := 'HOUSE';
  else
    raise exception 'SETUP_DELETE_ENTITY_INVALID';
  end if;

  if v_entity = 'PROGRAMME' then
    select p.name into v_name
    from public.programmes p
    where p.id = p_id
      and p.institution_id = v_institution_id
      and p.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count
    from public.student_academic_enrolments e
    join public.batches b on b.id = e.batch_id
    where e.programme_id = p_id and b.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;

    select count(*) into v_count
    from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.programme_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;

    select count(*) into v_count
    from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.programme_id = p_id and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;

    select count(*) into v_attendance_count
    from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.programme_id = p_id and s.campus_id = v_campus;
    -- Historical attendance remains stored; archiving setup must not erase it.

    select count(*) into v_count
    from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.programme_id = p_id and b.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;

    for v_child_id in
      select s.id from public.sections s
      join public.batches b on b.id = s.batch_id
      where b.programme_id = p_id
        and b.campus_id = v_campus
        and s.campus_id = v_campus
        and s.deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, v_campus, p_reason);
    end loop;
    for v_child_id in
      select id from public.subjects
      where programme_id = p_id and deleted_at is null
        and not exists (
          select 1 from public.academic_setup_campus_removals r
          where r.campus_id = v_campus and r.entity = 'SUBJECT' and r.entity_id = subjects.id and r.deleted_at is not null
        )
    loop
      perform public.soft_delete_academic_setup_record('SUBJECT', v_child_id, v_campus, p_reason);
    end loop;
    for v_child_id in
      select id from public.specializations
      where programme_id = p_id and deleted_at is null
        and not exists (
          select 1 from public.academic_setup_campus_removals r
          where r.campus_id = v_campus and r.entity = 'SPECIALIZATION' and r.entity_id = specializations.id and r.deleted_at is not null
        )
    loop
      perform public.soft_delete_academic_setup_record('SPECIALIZATION', v_child_id, v_campus, p_reason);
    end loop;
    for v_child_id in
      select id from public.batches
      where programme_id = p_id and campus_id = v_campus and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('BATCH', v_child_id, v_campus, p_reason);
    end loop;
    for v_child_id in
      select id from public.semesters
      where programme_id = p_id and deleted_at is null
        and not exists (
          select 1 from public.academic_setup_campus_removals r
          where r.campus_id = v_campus and r.entity = 'SEMESTER' and r.entity_id = semesters.id and r.deleted_at is not null
        )
    loop
      perform public.soft_delete_academic_setup_record('SEMESTER', v_child_id, v_campus, p_reason);
    end loop;

    v_deleted_at := public.hide_academic_setup_master_for_campus('PROGRAMME', p_id, v_campus, v_reason);
    return jsonb_build_object(
      'ok', true,
      'entity', 'PROGRAMME',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', true,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'ACADEMIC_YEAR' then
    select y.name into v_name
    from public.academic_years y
    where y.id = p_id and y.institution_id = v_institution_id and y.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_attendance_count
    from public.academic_attendance_sessions x
    join public.batches b on b.id = x.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;

    for v_child_id in
      select id from public.batches
      where academic_year_id = p_id and campus_id = v_campus and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('BATCH', v_child_id, v_campus, p_reason);
    end loop;

    v_deleted_at := public.hide_academic_setup_master_for_campus('ACADEMIC_YEAR', p_id, v_campus, v_reason);
    return jsonb_build_object(
      'ok', true,
      'entity', 'ACADEMIC_YEAR',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', true,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'BATCH' then
    select b.name, b.campus_id into v_name, v_campus_id
    from public.batches b
    where b.id = p_id and b.institution_id = v_institution_id and b.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.batch_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.academic_assessments x where x.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_attendance_count from public.academic_attendance_sessions x where x.batch_id = p_id;
    -- Historical attendance remains stored; archiving setup must not erase it.
    select count(*) into v_count from public.academic_teaching_materials x where x.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count from public.admission_student_handovers x where x.academic_batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;

    for v_child_id in
      select id from public.sections
      where batch_id = p_id and campus_id = v_campus and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, v_campus, p_reason);
    end loop;

    update public.batches
    set deleted_at = now(), deleted_by = auth.uid(), deletion_reason = v_reason, updated_by = auth.uid()
    where id = p_id and institution_id = v_institution_id and campus_id = v_campus and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object(
      'ok', true,
      'entity', 'BATCH',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', false,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'SEMESTER' then
    select s.name into v_name
    from public.semesters s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.semester_id = p_id and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count
    from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.semester_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count
    from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.semester_id = p_id and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_attendance_count
    from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.semester_id = p_id and s.campus_id = v_campus;
    -- Historical attendance remains stored; archiving setup must not erase it.

    select count(*) into v_count
    from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.semester_id = p_id and b.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;

    for v_child_id in
      select id from public.sections
      where semester_id = p_id and campus_id = v_campus and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, v_campus, p_reason);
    end loop;

    v_deleted_at := public.hide_academic_setup_master_for_campus('SEMESTER', p_id, v_campus, v_reason);
    return jsonb_build_object(
      'ok', true,
      'entity', 'SEMESTER',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', true,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'SECTION' then
    select s.name, s.campus_id into v_name, v_campus_id
    from public.sections s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.section_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.section_class_teacher_assignments c where c.section_id = p_id and c.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_CLASS_TEACHER'; end if;
    select count(*) into v_count from public.academic_assessments x where x.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_attendance_count from public.academic_attendance_sessions x where x.section_id = p_id;
    -- Historical attendance remains stored; archiving setup must not erase it.
    select count(*) into v_count
    from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where a.section_id = p_id and t.status <> 'ARCHIVED';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_TIMETABLE'; end if;
    select count(*) into v_count from public.academic_teaching_material_targets x where x.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count from public.admission_student_handovers x where x.academic_section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;

    update public.sections
    set deleted_at = now(), deleted_by = auth.uid(), deletion_reason = v_reason, updated_by = auth.uid()
    where id = p_id and institution_id = v_institution_id and campus_id = v_campus and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object(
      'ok', true,
      'entity', 'SECTION',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', false,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'SUBJECT' then
    select s.name into v_name
    from public.subjects s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count
    from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.subject_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count
    from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.subject_id = p_id and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_attendance_count
    from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.subject_id = p_id and s.campus_id = v_campus;
    -- Historical attendance remains stored; archiving setup must not erase it.
    select count(*) into v_count
    from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    join public.sections s on s.id = a.section_id
    where a.subject_id = p_id and t.status <> 'ARCHIVED' and s.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_TIMETABLE'; end if;

    select count(*) into v_count
    from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.subject_id = p_id and b.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;

    v_deleted_at := public.hide_academic_setup_master_for_campus('SUBJECT', p_id, v_campus, v_reason);
    return jsonb_build_object(
      'ok', true,
      'entity', 'SUBJECT',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', true,
      'preserved_attendance_sessions', v_attendance_count
    );
  end if;

  if v_entity = 'SPECIALIZATION' then
    select s.name into v_name
    from public.specializations s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count
    from public.student_academic_enrolments e
    join public.batches b on b.id = e.batch_id
    where e.specialization_id = p_id and b.campus_id = v_campus;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;

    v_deleted_at := public.hide_academic_setup_master_for_campus('SPECIALIZATION', p_id, v_campus, v_reason);
    return jsonb_build_object(
      'ok', true,
      'entity', 'SPECIALIZATION',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', true,
      'preserved_attendance_sessions', 0
    );
  end if;

  if v_entity = 'HOUSE' then
    select h.name, h.campus_id into v_name, v_campus_id
    from public.academic_houses h
    where h.id = p_id and h.institution_id = v_institution_id and h.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_house_assignments a where a.house_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_STUDENTS'; end if;
    select count(*) into v_count
    from public.academic_house_mentor_assignments a
    where a.house_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MENTORS'; end if;

    update public.academic_houses
    set deleted_at = now(), deleted_by = auth.uid(), deletion_reason = v_reason, updated_by = auth.uid()
    where id = p_id and institution_id = v_institution_id and campus_id = v_campus and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object(
      'ok', true,
      'entity', 'HOUSE',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at,
      'campus_id', v_campus,
      'shared', false,
      'preserved_attendance_sessions', 0
    );
  end if;

  raise exception 'SETUP_DELETE_ENTITY_INVALID';
end;
$$;

comment on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) is
  'Campus-wise recoverable Academic Setup archival. Preserves historical attendance sessions while enforcing all authorization, campus, enrolment, faculty, assessment, timetable, material, and admission guards.';

revoke all on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) from public, anon;
grant execute on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Restore: recover archived parent AND its campus-archived related setup records
-- ---------------------------------------------------------------------------
create or replace function public.restore_academic_setup_record(
  p_entity text,
  p_id uuid,
  p_campus_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entity text := upper(btrim(coalesce(p_entity, '')));
  v_institution_id uuid := public.current_app_user_institution_id();
  v_name text;
  v_campus_id uuid;
  v_code text;
  v_programme_id uuid;
  v_batch_id uuid;
  v_semester_id uuid;
  v_academic_year_id uuid;
  v_sequence_no integer;
  v_campus uuid;
  v_restored_semesters integer := 0;
  v_restored_subjects integer := 0;
  v_restored_specializations integer := 0;
  v_restored_batches integer := 0;
  v_restored_sections integer := 0;
  v_batch_row record;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'SETUP_RESTORE_FORBIDDEN';
  end if;
  if not public.is_academic_admin() then
    raise exception 'SETUP_RESTORE_FORBIDDEN';
  end if;
  if p_id is null then
    raise exception 'SETUP_RESTORE_NOT_FOUND';
  end if;
  if p_campus_id is null then
    raise exception 'SETUP_RESTORE_CAMPUS_REQUIRED';
  end if;
  begin
    v_campus := public.assert_academic_setup_target_campus(p_campus_id);
  exception
    when others then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
  end;

  if v_entity in ('PROGRAMME', 'PROGRAMMES') then
    v_entity := 'PROGRAMME';
  elsif v_entity in ('ACADEMIC_YEAR', 'ACADEMIC-YEARS', 'ACADEMIC_YEARS', 'YEAR') then
    v_entity := 'ACADEMIC_YEAR';
  elsif v_entity in ('BATCH', 'BATCHES', 'COHORT', 'COHORTS') then
    v_entity := 'BATCH';
  elsif v_entity in ('SEMESTER', 'SEMESTERS') then
    v_entity := 'SEMESTER';
  elsif v_entity in ('SECTION', 'SECTIONS') then
    v_entity := 'SECTION';
  elsif v_entity in ('SUBJECT', 'SUBJECTS') then
    v_entity := 'SUBJECT';
  elsif v_entity in ('SPECIALIZATION', 'SPECIALIZATIONS') then
    v_entity := 'SPECIALIZATION';
  elsif v_entity in ('HOUSE', 'HOUSES', 'ACADEMIC_HOUSE', 'ACADEMIC_HOUSES') then
    v_entity := 'HOUSE';
  else
    raise exception 'SETUP_RESTORE_ENTITY_INVALID';
  end if;

  if v_entity in ('PROGRAMME', 'ACADEMIC_YEAR', 'SEMESTER', 'SUBJECT', 'SPECIALIZATION') then
    if v_entity = 'PROGRAMME' then
      select p.name, p.code into v_name, v_code from public.programmes p
      where p.id = p_id and p.institution_id = v_institution_id and p.deleted_at is null;
    elsif v_entity = 'ACADEMIC_YEAR' then
      select y.name, y.code into v_name, v_code from public.academic_years y
      where y.id = p_id and y.institution_id = v_institution_id and y.deleted_at is null;
    elsif v_entity = 'SEMESTER' then
      select s.name, s.programme_id, s.sequence_no into v_name, v_programme_id, v_sequence_no from public.semesters s
      where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    elsif v_entity = 'SUBJECT' then
      select s.name, s.code, s.programme_id into v_name, v_code, v_programme_id from public.subjects s
      where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    else
      select s.name, s.code, s.programme_id into v_name, v_code, v_programme_id from public.specializations s
      where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    end if;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if not exists (
      select 1 from public.academic_setup_campus_removals r
      where r.campus_id = v_campus and r.entity = v_entity and r.entity_id = p_id and r.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_NOT_FOUND';
    end if;

    if v_entity in ('SEMESTER', 'SUBJECT', 'SPECIALIZATION') then
      if exists (
        select 1 from public.academic_setup_campus_removals r
        where r.campus_id = v_campus and r.entity = 'PROGRAMME' and r.entity_id = v_programme_id and r.deleted_at is not null
      ) then
        raise exception 'SETUP_RESTORE_PARENT_DELETED';
      end if;
    end if;

    update public.academic_setup_campus_removals
    set deleted_at = null, deleted_by = null, deletion_reason = null, updated_at = now()
    where campus_id = v_campus and entity = v_entity and entity_id = p_id and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    -- Cascade recovery for related setup records on this campus only.
    if v_entity = 'PROGRAMME' then
      update public.academic_setup_campus_removals r
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_at = now()
      from public.semesters sem
      where r.campus_id = v_campus
        and r.entity = 'SEMESTER'
        and r.entity_id = sem.id
        and r.deleted_at is not null
        and sem.programme_id = p_id
        and sem.institution_id = v_institution_id
        and sem.deleted_at is null;
      get diagnostics v_restored_semesters = row_count;

      update public.academic_setup_campus_removals r
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_at = now()
      from public.subjects sub
      where r.campus_id = v_campus
        and r.entity = 'SUBJECT'
        and r.entity_id = sub.id
        and r.deleted_at is not null
        and sub.programme_id = p_id
        and sub.institution_id = v_institution_id
        and sub.deleted_at is null;
      get diagnostics v_restored_subjects = row_count;

      update public.academic_setup_campus_removals r
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_at = now()
      from public.specializations spec
      where r.campus_id = v_campus
        and r.entity = 'SPECIALIZATION'
        and r.entity_id = spec.id
        and r.deleted_at is not null
        and spec.programme_id = p_id
        and spec.institution_id = v_institution_id
        and spec.deleted_at is null;
      get diagnostics v_restored_specializations = row_count;

      for v_batch_row in
        select b.id, b.name, b.academic_year_id
        from public.batches b
        where b.programme_id = p_id
          and b.institution_id = v_institution_id
          and b.campus_id = v_campus
          and b.deleted_at is not null
          and (
            b.academic_year_id is null
            or not exists (
              select 1 from public.academic_setup_campus_removals r
              where r.campus_id = v_campus and r.entity = 'ACADEMIC_YEAR'
                and r.entity_id = b.academic_year_id and r.deleted_at is not null
            )
          )
      loop
        if not exists (
          select 1 from public.batches o
          where o.campus_id = v_campus and o.id <> v_batch_row.id and o.deleted_at is null
            and o.programme_id = p_id
            and lower(btrim(o.name)) = lower(btrim(v_batch_row.name))
        ) then
          update public.batches
          set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
          where id = v_batch_row.id and campus_id = v_campus and deleted_at is not null;
          v_restored_batches := v_restored_batches + 1;
        end if;
      end loop;

      update public.sections s
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
      from public.batches b
      where s.batch_id = b.id
        and b.programme_id = p_id
        and b.campus_id = v_campus
        and b.deleted_at is null
        and s.institution_id = v_institution_id
        and s.campus_id = v_campus
        and s.deleted_at is not null
        and not exists (
          select 1 from public.academic_setup_campus_removals r
          where r.campus_id = v_campus and r.entity = 'SEMESTER'
            and r.entity_id = s.semester_id and r.deleted_at is not null
        );
      get diagnostics v_restored_sections = row_count;

    elsif v_entity = 'ACADEMIC_YEAR' then
      for v_batch_row in
        select b.id, b.name, b.programme_id
        from public.batches b
        where b.academic_year_id = p_id
          and b.institution_id = v_institution_id
          and b.campus_id = v_campus
          and b.deleted_at is not null
          and not exists (
            select 1 from public.academic_setup_campus_removals r
            where r.campus_id = v_campus and r.entity = 'PROGRAMME'
              and r.entity_id = b.programme_id and r.deleted_at is not null
          )
      loop
        if not exists (
          select 1 from public.batches o
          where o.campus_id = v_campus and o.id <> v_batch_row.id and o.deleted_at is null
            and o.programme_id = v_batch_row.programme_id
            and lower(btrim(o.name)) = lower(btrim(v_batch_row.name))
        ) then
          update public.batches
          set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
          where id = v_batch_row.id and campus_id = v_campus and deleted_at is not null;
          v_restored_batches := v_restored_batches + 1;
        end if;
      end loop;

      update public.sections s
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
      from public.batches b
      where s.batch_id = b.id
        and b.academic_year_id = p_id
        and b.campus_id = v_campus
        and b.deleted_at is null
        and s.institution_id = v_institution_id
        and s.campus_id = v_campus
        and s.deleted_at is not null
        and not exists (
          select 1 from public.academic_setup_campus_removals r
          where r.campus_id = v_campus and r.entity = 'SEMESTER'
            and r.entity_id = s.semester_id and r.deleted_at is not null
        );
      get diagnostics v_restored_sections = row_count;

    elsif v_entity = 'SEMESTER' then
      update public.sections s
      set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
      from public.batches b
      where s.batch_id = b.id
        and s.semester_id = p_id
        and b.campus_id = v_campus
        and b.deleted_at is null
        and s.institution_id = v_institution_id
        and s.campus_id = v_campus
        and s.deleted_at is not null;
      get diagnostics v_restored_sections = row_count;
    end if;

    return jsonb_build_object(
      'ok', true,
      'entity', v_entity,
      'id', p_id,
      'name', v_name,
      'campus_id', v_campus,
      'shared', true,
      'restored_related', jsonb_build_object(
        'semesters', v_restored_semesters,
        'subjects', v_restored_subjects,
        'specializations', v_restored_specializations,
        'batches', v_restored_batches,
        'sections', v_restored_sections
      )
    );
  end if;

  if v_entity = 'BATCH' then
    select b.name, b.campus_id, b.programme_id, b.academic_year_id, b.code
      into v_name, v_campus_id, v_programme_id, v_academic_year_id, v_code
    from public.batches b
    where b.id = p_id and b.institution_id = v_institution_id and b.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;
    if exists (
      select 1 from public.academic_setup_campus_removals r
      where r.campus_id = v_campus and r.entity = 'PROGRAMME' and r.entity_id = v_programme_id and r.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if v_academic_year_id is not null and exists (
      select 1 from public.academic_setup_campus_removals r
      where r.campus_id = v_campus and r.entity = 'ACADEMIC_YEAR' and r.entity_id = v_academic_year_id and r.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if exists (
      select 1 from public.batches o
      where o.campus_id = v_campus and o.id <> p_id and o.deleted_at is null
        and o.programme_id = v_programme_id
        and lower(btrim(o.name)) = lower(btrim(v_name))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;
    update public.batches
    set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
    where id = p_id and campus_id = v_campus and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    update public.sections s
    set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
    where s.batch_id = p_id
      and s.institution_id = v_institution_id
      and s.campus_id = v_campus
      and s.deleted_at is not null
      and not exists (
        select 1 from public.academic_setup_campus_removals r
        where r.campus_id = v_campus and r.entity = 'SEMESTER'
          and r.entity_id = s.semester_id and r.deleted_at is not null
      );
    get diagnostics v_restored_sections = row_count;

    return jsonb_build_object(
      'ok', true,
      'entity', 'BATCH',
      'id', p_id,
      'name', v_name,
      'campus_id', v_campus,
      'shared', false,
      'restored_related', jsonb_build_object(
        'semesters', 0,
        'subjects', 0,
        'specializations', 0,
        'batches', 0,
        'sections', v_restored_sections
      )
    );
  end if;

  if v_entity = 'SECTION' then
    select s.name, s.campus_id, s.batch_id, s.semester_id into v_name, v_campus_id, v_batch_id, v_semester_id
    from public.sections s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;
    if exists (select 1 from public.batches b where b.id = v_batch_id and b.deleted_at is not null) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if exists (
      select 1 from public.academic_setup_campus_removals r
      where r.campus_id = v_campus and r.entity = 'SEMESTER' and r.entity_id = v_semester_id and r.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    update public.sections
    set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
    where id = p_id and campus_id = v_campus and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'SECTION', 'id', p_id, 'name', v_name, 'campus_id', v_campus, 'shared', false);
  end if;

  if v_entity = 'HOUSE' then
    select h.name, h.campus_id, h.code into v_name, v_campus_id, v_code
    from public.academic_houses h
    where h.id = p_id and h.institution_id = v_institution_id and h.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus
       or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;
    if exists (
      select 1 from public.academic_houses o
      where o.campus_id = v_campus and o.id <> p_id and o.deleted_at is null and lower(o.code) = lower(v_code)
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;
    update public.academic_houses
    set deleted_at = null, deleted_by = null, deletion_reason = null, updated_by = auth.uid()
    where id = p_id and campus_id = v_campus and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'HOUSE', 'id', p_id, 'name', v_name, 'campus_id', v_campus, 'shared', false);
  end if;

  raise exception 'SETUP_RESTORE_ENTITY_INVALID';
end;
$$;

comment on function public.restore_academic_setup_record(text, uuid, uuid) is
  'Restores a campus-wise Academic Setup removal and recovers its campus-archived child setup records on p_campus_id only.';

revoke all on function public.restore_academic_setup_record(text, uuid, uuid) from public, anon;
grant execute on function public.restore_academic_setup_record(text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Delete Impact Preview RPC (campus-scoped, read-only, exact DB counts)
-- ---------------------------------------------------------------------------
create or replace function public.preview_academic_setup_delete_impact(
  p_entity text,
  p_id uuid,
  p_campus_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_entity text := upper(btrim(coalesce(p_entity, '')));
  v_institution_id uuid := public.current_app_user_institution_id();
  v_campus uuid;
  v_campus_name text;
  v_name text;
  v_campus_id uuid;
  v_shared boolean := false;

  v_programmes integer := 0;
  v_academic_years integer := 0;
  v_batches integer := 0;
  v_sections integer := 0;
  v_semesters integer := 0;
  v_subjects integer := 0;
  v_specializations integer := 0;
  v_houses integer := 0;

  v_attendance_sessions integer := 0;

  v_enrolments integer := 0;
  v_faculty_assignments integer := 0;
  v_class_teachers integer := 0;
  v_assessments integer := 0;
  v_assessment_marks integer := 0;
  v_materials integer := 0;
  v_timetable_entries integer := 0;
  v_admissions integer := 0;
  v_house_students integer := 0;
  v_house_mentors integer := 0;
  v_can_delete boolean := false;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'SETUP_DELETE_FORBIDDEN';
  end if;
  if not public.is_academic_admin() then
    raise exception 'SETUP_DELETE_FORBIDDEN';
  end if;
  if p_id is null then
    raise exception 'SETUP_DELETE_NOT_FOUND';
  end if;
  v_campus := public.assert_academic_setup_target_campus(p_campus_id);
  select c.name into v_campus_name from public.campuses c where c.id = v_campus;

  if v_entity in ('PROGRAMME', 'PROGRAMMES') then
    v_entity := 'PROGRAMME';
  elsif v_entity in ('ACADEMIC_YEAR', 'ACADEMIC-YEARS', 'ACADEMIC_YEARS', 'YEAR') then
    v_entity := 'ACADEMIC_YEAR';
  elsif v_entity in ('BATCH', 'BATCHES', 'COHORT', 'COHORTS') then
    v_entity := 'BATCH';
  elsif v_entity in ('SEMESTER', 'SEMESTERS') then
    v_entity := 'SEMESTER';
  elsif v_entity in ('SECTION', 'SECTIONS') then
    v_entity := 'SECTION';
  elsif v_entity in ('SUBJECT', 'SUBJECTS') then
    v_entity := 'SUBJECT';
  elsif v_entity in ('SPECIALIZATION', 'SPECIALIZATIONS') then
    v_entity := 'SPECIALIZATION';
  elsif v_entity in ('HOUSE', 'HOUSES', 'ACADEMIC_HOUSE', 'ACADEMIC_HOUSES') then
    v_entity := 'HOUSE';
  else
    raise exception 'SETUP_DELETE_ENTITY_INVALID';
  end if;

  if v_entity = 'PROGRAMME' then
    v_shared := true;
    select p.name into v_name from public.programmes p
    where p.id = p_id and p.institution_id = v_institution_id and p.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    v_programmes := 1;
    select count(*) into v_batches from public.batches b
    where b.programme_id = p_id and b.campus_id = v_campus and b.deleted_at is null;
    select count(*) into v_sections from public.sections s
    join public.batches b on b.id = s.batch_id
    where b.programme_id = p_id and b.campus_id = v_campus and s.campus_id = v_campus and s.deleted_at is null;
    select count(*) into v_semesters from public.semesters sem
    where sem.programme_id = p_id and sem.deleted_at is null
      and not exists (
        select 1 from public.academic_setup_campus_removals r
        where r.campus_id = v_campus and r.entity = 'SEMESTER' and r.entity_id = sem.id and r.deleted_at is not null
      );
    select count(*) into v_subjects from public.subjects sub
    where sub.programme_id = p_id and sub.deleted_at is null
      and not exists (
        select 1 from public.academic_setup_campus_removals r
        where r.campus_id = v_campus and r.entity = 'SUBJECT' and r.entity_id = sub.id and r.deleted_at is not null
      );
    select count(*) into v_specializations from public.specializations spec
    where spec.programme_id = p_id and spec.deleted_at is null
      and not exists (
        select 1 from public.academic_setup_campus_removals r
        where r.campus_id = v_campus and r.entity = 'SPECIALIZATION' and r.entity_id = spec.id and r.deleted_at is not null
      );

    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.programme_id = p_id and s.campus_id = v_campus;

    select count(*) into v_enrolments from public.student_academic_enrolments e
    join public.batches b on b.id = e.batch_id
    where e.programme_id = p_id and b.campus_id = v_campus;
    select count(*) into v_faculty_assignments from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.programme_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    select count(*) into v_class_teachers from public.section_class_teacher_assignments c
    join public.sections s on s.id = c.section_id
    join public.batches b on b.id = s.batch_id
    where b.programme_id = p_id and b.campus_id = v_campus and c.status = 'ACTIVE';
    select count(*) into v_assessments from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.programme_id = p_id and s.campus_id = v_campus;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    join public.sections s on s.id = x.section_id
    where x.programme_id = p_id and s.campus_id = v_campus;
    select count(*) into v_materials from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.programme_id = p_id and b.campus_id = v_campus;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    join public.sections s on s.id = a.section_id
    where a.programme_id = p_id and s.campus_id = v_campus and t.status <> 'ARCHIVED';
    select count(*) into v_admissions from public.admission_student_handovers x
    join public.batches b on b.id = x.academic_batch_id
    where b.programme_id = p_id and b.campus_id = v_campus;

  elsif v_entity = 'ACADEMIC_YEAR' then
    v_shared := true;
    select y.name into v_name from public.academic_years y
    where y.id = p_id and y.institution_id = v_institution_id and y.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    v_academic_years := 1;
    select count(*) into v_batches from public.batches b
    where b.academic_year_id = p_id and b.campus_id = v_campus and b.deleted_at is null;
    select count(*) into v_sections from public.sections s
    join public.batches b on b.id = s.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus and s.campus_id = v_campus and s.deleted_at is null;

    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x
    join public.batches b on b.id = x.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;

    select count(*) into v_enrolments from public.student_academic_enrolments e
    join public.batches b on b.id = e.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;
    select count(*) into v_faculty_assignments from public.faculty_assignments a
    join public.batches b on b.id = a.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus and a.status = 'ACTIVE';
    select count(*) into v_class_teachers from public.section_class_teacher_assignments c
    join public.sections s on s.id = c.section_id
    join public.batches b on b.id = s.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus and c.status = 'ACTIVE';
    select count(*) into v_assessments from public.academic_assessments x
    join public.batches b on b.id = x.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    join public.batches b on b.id = x.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;
    select count(*) into v_materials from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    join public.batches b on b.id = a.batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus and t.status <> 'ARCHIVED';
    select count(*) into v_admissions from public.admission_student_handovers x
    join public.batches b on b.id = x.academic_batch_id
    where b.academic_year_id = p_id and b.campus_id = v_campus;

  elsif v_entity = 'BATCH' then
    select b.name, b.campus_id into v_name, v_campus_id from public.batches b
    where b.id = p_id and b.institution_id = v_institution_id and b.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    v_batches := 1;
    select count(*) into v_sections from public.sections s
    where s.batch_id = p_id and s.campus_id = v_campus and s.deleted_at is null;
    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x where x.batch_id = p_id;
    select count(*) into v_enrolments from public.student_academic_enrolments e where e.batch_id = p_id;
    select count(*) into v_faculty_assignments from public.faculty_assignments a where a.batch_id = p_id and a.status = 'ACTIVE';
    select count(*) into v_class_teachers from public.section_class_teacher_assignments c
    join public.sections s on s.id = c.section_id
    where s.batch_id = p_id and c.status = 'ACTIVE';
    select count(*) into v_assessments from public.academic_assessments x where x.batch_id = p_id;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    where x.batch_id = p_id;
    select count(*) into v_materials from public.academic_teaching_materials x where x.batch_id = p_id;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where a.batch_id = p_id and t.status <> 'ARCHIVED';
    select count(*) into v_admissions from public.admission_student_handovers x where x.academic_batch_id = p_id;

  elsif v_entity = 'SEMESTER' then
    v_shared := true;
    select s.name into v_name from public.semesters s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    v_semesters := 1;
    select count(*) into v_sections from public.sections s
    where s.semester_id = p_id and s.campus_id = v_campus and s.deleted_at is null;
    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.semester_id = p_id and s.campus_id = v_campus;
    select count(*) into v_enrolments from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.semester_id = p_id and s.campus_id = v_campus;
    select count(*) into v_faculty_assignments from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.semester_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    select count(*) into v_class_teachers from public.section_class_teacher_assignments c
    join public.sections s on s.id = c.section_id
    where s.semester_id = p_id and s.campus_id = v_campus and c.status = 'ACTIVE';
    select count(*) into v_assessments from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.semester_id = p_id and s.campus_id = v_campus;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    join public.sections s on s.id = x.section_id
    where x.semester_id = p_id and s.campus_id = v_campus;
    select count(*) into v_materials from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.semester_id = p_id and b.campus_id = v_campus;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    join public.sections s on s.id = a.section_id
    where s.semester_id = p_id and s.campus_id = v_campus and t.status <> 'ARCHIVED';
    select count(*) into v_admissions from public.admission_student_handovers x
    join public.sections s on s.id = x.academic_section_id
    where s.semester_id = p_id and s.campus_id = v_campus;

  elsif v_entity = 'SECTION' then
    select s.name, s.campus_id into v_name, v_campus_id from public.sections s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    v_sections := 1;
    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x where x.section_id = p_id;
    select count(*) into v_enrolments from public.student_academic_enrolments e where e.section_id = p_id;
    select count(*) into v_faculty_assignments from public.faculty_assignments a where a.section_id = p_id and a.status = 'ACTIVE';
    select count(*) into v_class_teachers from public.section_class_teacher_assignments c where c.section_id = p_id and c.status = 'ACTIVE';
    select count(*) into v_assessments from public.academic_assessments x where x.section_id = p_id;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    where x.section_id = p_id;
    select count(*) into v_materials from public.academic_teaching_material_targets x where x.section_id = p_id;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where a.section_id = p_id and t.status <> 'ARCHIVED';
    select count(*) into v_admissions from public.admission_student_handovers x where x.academic_section_id = p_id;

  elsif v_entity = 'SUBJECT' then
    v_shared := true;
    select s.name into v_name from public.subjects s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    v_subjects := 1;
    select count(*) into v_attendance_sessions from public.academic_attendance_sessions x
    join public.sections s on s.id = x.section_id
    where x.subject_id = p_id and s.campus_id = v_campus;
    select count(*) into v_faculty_assignments from public.faculty_assignments a
    join public.sections s on s.id = a.section_id
    where a.subject_id = p_id and a.status = 'ACTIVE' and s.campus_id = v_campus;
    select count(*) into v_assessments from public.academic_assessments x
    join public.sections s on s.id = x.section_id
    where x.subject_id = p_id and s.campus_id = v_campus;
    select count(*) into v_assessment_marks from public.academic_assessment_marks m
    join public.academic_assessments x on x.id = m.assessment_id
    join public.sections s on s.id = x.section_id
    where x.subject_id = p_id and s.campus_id = v_campus;
    select count(*) into v_materials from public.academic_teaching_materials x
    join public.batches b on b.id = x.batch_id
    where x.subject_id = p_id and b.campus_id = v_campus;
    select count(*) into v_timetable_entries from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    join public.sections s on s.id = a.section_id
    where a.subject_id = p_id and s.campus_id = v_campus and t.status <> 'ARCHIVED';

  elsif v_entity = 'SPECIALIZATION' then
    v_shared := true;
    select s.name into v_name from public.specializations s
    where s.id = p_id and s.institution_id = v_institution_id and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    v_specializations := 1;
    select count(*) into v_enrolments from public.student_academic_enrolments e
    join public.batches b on b.id = e.batch_id
    where e.specialization_id = p_id and b.campus_id = v_campus;

  elsif v_entity = 'HOUSE' then
    select h.name, h.campus_id into v_name, v_campus_id from public.academic_houses h
    where h.id = p_id and h.institution_id = v_institution_id and h.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if v_campus_id is distinct from v_campus or not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    v_houses := 1;
    select count(*) into v_house_students from public.student_house_assignments a where a.house_id = p_id;
    select count(*) into v_house_mentors from public.academic_house_mentor_assignments a where a.house_id = p_id and a.status = 'ACTIVE';
  end if;

  v_can_delete := (
    v_enrolments = 0
    and v_faculty_assignments = 0
    and v_class_teachers = 0
    and v_assessments = 0
    and v_materials = 0
    and v_timetable_entries = 0
    and v_admissions = 0
    and v_house_students = 0
    and v_house_mentors = 0
  );

  return jsonb_build_object(
    'entity', v_entity,
    'id', p_id,
    'name', v_name,
    'campusId', v_campus,
    'campusName', coalesce(v_campus_name, 'Selected campus'),
    'shared', v_shared,
    'canDelete', v_can_delete,
    'willArchive', jsonb_build_object(
      'programmes', v_programmes,
      'academicYears', v_academic_years,
      'batches', v_batches,
      'sections', v_sections,
      'semesters', v_semesters,
      'subjects', v_subjects,
      'specializations', v_specializations,
      'houses', v_houses
    ),
    'preserved', jsonb_build_object(
      'attendanceSessions', v_attendance_sessions
    ),
    'blockers', jsonb_build_object(
      'studentEnrolments', v_enrolments,
      'facultyAssignments', v_faculty_assignments,
      'classTeacherAssignments', v_class_teachers,
      'assessments', v_assessments,
      'assessmentMarks', v_assessment_marks,
      'teachingMaterials', v_materials,
      'timetableEntries', v_timetable_entries,
      'admissionHandovers', v_admissions,
      'houseStudents', v_house_students,
      'houseMentors', v_house_mentors
    )
  );
end;
$$;

comment on function public.preview_academic_setup_delete_impact(text, uuid, uuid) is
  'Read-only campus-scoped impact preview before recoverable Academic Setup archival. Returns exact setup counts, preserved historical attendance count, and blocking academic dependency counts.';

revoke all on function public.preview_academic_setup_delete_impact(text, uuid, uuid) from public, anon;
grant execute on function public.preview_academic_setup_delete_impact(text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Guard against NEW attendance sessions on archived/hidden setup records
-- ---------------------------------------------------------------------------
create or replace function public.prevent_attendance_session_on_archived_setup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_section_campus uuid;
  v_section_deleted timestamptz;
  v_batch_deleted timestamptz;
begin
  select s.campus_id, s.deleted_at
    into v_section_campus, v_section_deleted
  from public.sections s
  where s.id = new.section_id;

  if v_section_deleted is not null then
    raise exception 'ATTENDANCE_SETUP_ARCHIVED';
  end if;

  select b.deleted_at into v_batch_deleted
  from public.batches b
  where b.id = new.batch_id;

  if v_batch_deleted is not null then
    raise exception 'ATTENDANCE_SETUP_ARCHIVED';
  end if;

  if v_section_campus is not null then
    if exists (
      select 1
      from public.academic_setup_campus_removals r
      where r.campus_id = v_section_campus
        and r.deleted_at is not null
        and (
          (r.entity = 'PROGRAMME' and r.entity_id = new.programme_id)
          or (r.entity = 'SEMESTER' and r.entity_id = new.semester_id)
          or (new.subject_id is not null and r.entity = 'SUBJECT' and r.entity_id = new.subject_id)
        )
    ) then
      raise exception 'ATTENDANCE_SETUP_ARCHIVED';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prevent_attendance_session_on_archived_setup on public.academic_attendance_sessions;
create trigger trg_prevent_attendance_session_on_archived_setup
before insert on public.academic_attendance_sessions
for each row
execute function public.prevent_attendance_session_on_archived_setup();

commit;
