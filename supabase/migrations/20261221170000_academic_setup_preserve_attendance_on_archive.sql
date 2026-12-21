-- Campus-scoped recoverable academic setup archival retains historical attendance.
-- All existing authorization, enrollment, active faculty, assessment, materials,
-- timetable and admission dependency checks remain in force.
-- Historical attendance is never updated or deleted by this migration.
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

    select count(*) into v_count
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
    return jsonb_build_object('ok', true, 'entity', 'PROGRAMME', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', true);
  end if;

  if v_entity = 'ACADEMIC_YEAR' then
    select y.name into v_name
    from public.academic_years y
    where y.id = p_id and y.institution_id = v_institution_id and y.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    for v_child_id in
      select id from public.batches
      where academic_year_id = p_id and campus_id = v_campus and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('BATCH', v_child_id, v_campus, p_reason);
    end loop;

    v_deleted_at := public.hide_academic_setup_master_for_campus('ACADEMIC_YEAR', p_id, v_campus, v_reason);
    return jsonb_build_object('ok', true, 'entity', 'ACADEMIC_YEAR', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', true);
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
    select count(*) into v_count from public.academic_attendance_sessions x where x.batch_id = p_id;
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
    return jsonb_build_object('ok', true, 'entity', 'BATCH', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', false);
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
    select count(*) into v_count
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
    return jsonb_build_object('ok', true, 'entity', 'SEMESTER', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', true);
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
    select count(*) into v_count from public.academic_attendance_sessions x where x.section_id = p_id;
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
    return jsonb_build_object('ok', true, 'entity', 'SECTION', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', false);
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
    select count(*) into v_count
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
    return jsonb_build_object('ok', true, 'entity', 'SUBJECT', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', true);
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
    return jsonb_build_object('ok', true, 'entity', 'SPECIALIZATION', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', true);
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
    return jsonb_build_object('ok', true, 'entity', 'HOUSE', 'id', p_id, 'name', v_name, 'deleted_at', v_deleted_at, 'campus_id', v_campus, 'shared', false);
  end if;

  raise exception 'SETUP_DELETE_ENTITY_INVALID';
end;
$$;
commit;
