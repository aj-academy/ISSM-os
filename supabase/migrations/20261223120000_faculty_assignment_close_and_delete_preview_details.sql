-- ISSM College OS — Independent Class Teacher / Mentor Close RPCs, Optional Assignment Specialization,
-- and Detailed Delete Impact Preview
-- Migration: 20261223120000_faculty_assignment_close_and_delete_preview_details.sql
--
-- Scope:
--   1. Optional nullable specialization_id on public.faculty_assignments (backward-compatible).
--   2. close_section_class_teacher RPC: independently close an active class teacher assignment
--      with effective_to + audit log, without modifying faculty_profiles, users, or other assignments.
--   3. close_academic_house_mentor RPC: independently end an active house mentor assignment
--      with effective_to + audit log, without modifying faculty_profiles, users, or other assignments.
--   4. Upgrade preview_academic_setup_delete_impact to return exact blockerDetails arrays
--      (faculty, programme, academic year, batch, semester, section, subject, assessment/marks,
--      timetable, teaching materials, enrolments, handovers, houses/mentors) while preserving
--      every existing response key and enforcing campus + REAL/TEST isolation.
--
-- Does NOT modify historical attendance, assessments, marks, enrolments, or faculty profiles.
-- Does NOT automatically reactivate ended assignments when Academic Setup is restored.

begin;

-- ---------------------------------------------------------------------------
-- 1) Optional specialization_id on faculty_assignments
-- ---------------------------------------------------------------------------
alter table public.faculty_assignments
  add column if not exists specialization_id uuid
    references public.specializations (id) on delete restrict;

create index if not exists faculty_assignments_specialization_idx
  on public.faculty_assignments (specialization_id)
  where specialization_id is not null;

-- ---------------------------------------------------------------------------
-- 2) Independently close an active section class teacher assignment
-- ---------------------------------------------------------------------------
create or replace function public.close_section_class_teacher(
  p_assignment_id uuid,
  p_campus_id uuid,
  p_effective_to timestamptz default now(),
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.section_class_teacher_assignments%rowtype;
  v_section_campus uuid;
  v_effective_to timestamptz := coalesce(p_effective_to, now());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_row
  from public.section_class_teacher_assignments a
  where a.id = p_assignment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'CLASS_TEACHER_ASSIGNMENT_NOT_FOUND';
  end if;

  select s.campus_id into v_section_campus
  from public.sections s
  where s.id = v_row.section_id
    and s.institution_id = v_inst;
  if v_section_campus is null or v_section_campus is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if not public.operational_row_campus_visible(v_section_campus) then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;
  if not public.user_id_data_class_visible(v_row.faculty_user_id) then
    raise exception 'DATA_CLASS_FORBIDDEN';
  end if;

  if v_row.status = 'CLOSED' then
    return jsonb_build_object(
      'ok', true,
      'id', v_row.id,
      'status', 'CLOSED',
      'effective_to', v_row.effective_to,
      'already_closed', true
    );
  end if;

  if v_effective_to < v_row.effective_from then
    v_effective_to := v_row.effective_from;
  end if;

  update public.section_class_teacher_assignments
  set status = 'CLOSED',
      effective_to = v_effective_to,
      updated_at = now()
  where id = v_row.id
    and institution_id = v_inst;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'SECTION_CLASS_TEACHER_CLOSED', 'section_class_teacher_assignments', v_row.id,
    jsonb_build_object('section_id', v_row.section_id, 'faculty_user_id', v_row.faculty_user_id, 'status', 'ACTIVE', 'effective_from', v_row.effective_from),
    jsonb_build_object('section_id', v_row.section_id, 'faculty_user_id', v_row.faculty_user_id, 'status', 'CLOSED', 'effective_to', v_effective_to, 'campus_id', p_campus_id),
    v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'status', 'CLOSED',
    'effective_to', v_effective_to,
    'already_closed', false
  );
end;
$$;

comment on function public.close_section_class_teacher(uuid, uuid, timestamptz, text) is
  'Independently closes an active section class teacher assignment while preserving history and leaving the faculty profile and other assignments active.';

revoke all on function public.close_section_class_teacher(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.close_section_class_teacher(uuid, uuid, timestamptz, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Independently end an active academic house mentor assignment
-- ---------------------------------------------------------------------------
create or replace function public.close_academic_house_mentor(
  p_assignment_id uuid,
  p_campus_id uuid,
  p_effective_to timestamptz default now(),
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.academic_house_mentor_assignments%rowtype;
  v_house_campus uuid;
  v_effective_to timestamptz := coalesce(p_effective_to, now());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_role text;
begin
  if v_actor is null or v_inst is null or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_row
  from public.academic_house_mentor_assignments a
  where a.id = p_assignment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'MENTOR_ASSIGNMENT_NOT_FOUND';
  end if;

  select h.campus_id into v_house_campus
  from public.academic_houses h
  where h.id = v_row.house_id
    and h.institution_id = v_inst;
  if v_house_campus is null or v_house_campus is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if not public.operational_row_campus_visible(v_house_campus) then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;
  if not public.user_id_data_class_visible(v_row.faculty_user_id) then
    raise exception 'DATA_CLASS_FORBIDDEN';
  end if;

  if v_row.status = 'CLOSED' then
    return jsonb_build_object(
      'ok', true,
      'id', v_row.id,
      'status', 'CLOSED',
      'effective_to', v_row.effective_to,
      'already_closed', true
    );
  end if;

  if v_effective_to < v_row.effective_from then
    v_effective_to := v_row.effective_from;
  end if;

  update public.academic_house_mentor_assignments
  set status = 'CLOSED',
      effective_to = v_effective_to,
      updated_at = now()
  where id = v_row.id
    and institution_id = v_inst;

  v_role := case when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ACADEMIC_ADMIN' end;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst, v_actor, v_role, 'ACADEMIC_HOUSE_MENTOR_CLOSED', 'academic_house_mentor_assignments', v_row.id,
    jsonb_build_object('house_id', v_row.house_id, 'faculty_user_id', v_row.faculty_user_id, 'status', 'ACTIVE', 'effective_from', v_row.effective_from),
    jsonb_build_object('house_id', v_row.house_id, 'faculty_user_id', v_row.faculty_user_id, 'status', 'CLOSED', 'effective_to', v_effective_to, 'campus_id', p_campus_id),
    v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'status', 'CLOSED',
    'effective_to', v_effective_to,
    'already_closed', false
  );
end;
$$;

comment on function public.close_academic_house_mentor(uuid, uuid, timestamptz, text) is
  'Independently ends an active house mentor assignment while preserving history and leaving the faculty profile and other assignments active.';

revoke all on function public.close_academic_house_mentor(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.close_academic_house_mentor(uuid, uuid, timestamptz, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Enhanced Delete Impact Preview RPC with detailed affected records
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

  v_detail_faculty jsonb := '[]'::jsonb;
  v_detail_ct jsonb := '[]'::jsonb;
  v_detail_assessments jsonb := '[]'::jsonb;
  v_detail_timetable jsonb := '[]'::jsonb;
  v_detail_materials jsonb := '[]'::jsonb;
  v_detail_enrolments jsonb := '[]'::jsonb;
  v_detail_handovers jsonb := '[]'::jsonb;
  v_detail_house_students jsonb := '[]'::jsonb;
  v_detail_house_mentors jsonb := '[]'::jsonb;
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
  if not public.operational_row_campus_visible(v_campus) then
    raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
  end if;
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

  -- Entity validation + willArchive / preserved attendance / scalar blocker counts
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

  -- Bounded detailed blocker records (max 50 per category, campus-scoped)
  if v_faculty_assignments > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_faculty
    from (
      select jsonb_build_object(
        'id', a.id,
        'facultyProfileId', a.faculty_profile_id,
        'facultyName', coalesce(fp.full_name, 'Faculty'),
        'employeeId', fp.employee_id,
        'programmeName', p.name,
        'academicYearName', ay.name,
        'batchName', b.name,
        'semesterName', sem.name,
        'sectionName', sec.name,
        'subjectName', sub.name,
        'status', a.status,
        'effectiveFrom', a.effective_from
      ) as item
      from public.faculty_assignments a
      join public.sections sec on sec.id = a.section_id and sec.campus_id = v_campus
      left join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      left join public.programmes p on p.id = a.programme_id
      left join public.batches b on b.id = a.batch_id
      left join public.academic_years ay on ay.id = b.academic_year_id
      left join public.semesters sem on sem.id = a.semester_id
      left join public.subjects sub on sub.id = a.subject_id
      where a.status = 'ACTIVE'
        and (
          (v_entity = 'PROGRAMME' and a.programme_id = p_id)
          or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id)
          or (v_entity = 'BATCH' and a.batch_id = p_id)
          or (v_entity = 'SEMESTER' and a.semester_id = p_id)
          or (v_entity = 'SECTION' and a.section_id = p_id)
          or (v_entity = 'SUBJECT' and a.subject_id = p_id)
        )
      order by fp.full_name nulls last, sec.name
      limit 50
    ) q;
  end if;

  if v_class_teachers > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_ct
    from (
      select jsonb_build_object(
        'id', c.id,
        'facultyUserId', c.faculty_user_id,
        'facultyProfileId', fp.id,
        'facultyName', coalesce(fp.full_name, u.full_name, 'Faculty'),
        'employeeId', fp.employee_id,
        'programmeName', p.name,
        'academicYearName', ay.name,
        'batchName', b.name,
        'semesterName', sem.name,
        'sectionName', sec.name,
        'sectionId', sec.id,
        'status', c.status,
        'effectiveFrom', c.effective_from
      ) as item
      from public.section_class_teacher_assignments c
      join public.sections sec on sec.id = c.section_id and sec.campus_id = v_campus
      left join public.batches b on b.id = sec.batch_id
      left join public.programmes p on p.id = b.programme_id
      left join public.academic_years ay on ay.id = b.academic_year_id
      left join public.semesters sem on sem.id = sec.semester_id
      left join public.users u on u.id = c.faculty_user_id
      left join public.faculty_profiles fp on fp.user_id = c.faculty_user_id
      where c.status = 'ACTIVE'
        and (
          (v_entity = 'PROGRAMME' and b.programme_id = p_id)
          or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id)
          or (v_entity = 'BATCH' and sec.batch_id = p_id)
          or (v_entity = 'SEMESTER' and sec.semester_id = p_id)
          or (v_entity = 'SECTION' and c.section_id = p_id)
        )
      order by sec.name, fp.full_name nulls last
      limit 50
    ) q;
  end if;

  if v_assessments > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_assessments
    from (
      select jsonb_build_object(
        'id', x.id,
        'title', coalesce(x.title, 'Assessment'),
        'programmeName', p.name,
        'academicYearName', ay.name,
        'batchName', b.name,
        'semesterName', sem.name,
        'sectionName', sec.name,
        'subjectName', sub.name,
        'status', x.status,
        'marksCount', (select count(*) from public.academic_assessment_marks m where m.assessment_id = x.id)
      ) as item
      from public.academic_assessments x
      join public.sections sec on sec.id = x.section_id and sec.campus_id = v_campus
      left join public.programmes p on p.id = x.programme_id
      left join public.batches b on b.id = x.batch_id
      left join public.academic_years ay on ay.id = b.academic_year_id
      left join public.semesters sem on sem.id = x.semester_id
      left join public.subjects sub on sub.id = x.subject_id
      where (
        (v_entity = 'PROGRAMME' and x.programme_id = p_id)
        or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id)
        or (v_entity = 'BATCH' and x.batch_id = p_id)
        or (v_entity = 'SEMESTER' and x.semester_id = p_id)
        or (v_entity = 'SECTION' and x.section_id = p_id)
        or (v_entity = 'SUBJECT' and x.subject_id = p_id)
      )
      order by x.created_at desc nulls last
      limit 50
    ) q;
  end if;

  if v_timetable_entries > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_timetable
    from (
      select jsonb_build_object(
        'id', t.id,
        'dayOrDate', coalesce(t.specific_date::text, t.day_of_week::text, 'Scheduled'),
        'startTime', t.start_time::text,
        'endTime', t.end_time::text,
        'facultyName', coalesce(fp.full_name, 'Faculty'),
        'programmeName', p.name,
        'semesterName', sem.name,
        'sectionName', sec.name,
        'subjectName', sub.name,
        'status', t.status
      ) as item
      from public.timetable_entries t
      join public.faculty_assignments a on a.id = t.faculty_assignment_id
      join public.sections sec on sec.id = a.section_id and sec.campus_id = v_campus
      left join public.batches b on b.id = a.batch_id
      left join public.faculty_profiles fp on fp.id = a.faculty_profile_id
      left join public.programmes p on p.id = a.programme_id
      left join public.semesters sem on sem.id = a.semester_id
      left join public.subjects sub on sub.id = a.subject_id
      where t.status <> 'ARCHIVED'
        and (
          (v_entity = 'PROGRAMME' and a.programme_id = p_id)
          or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id)
          or (v_entity = 'BATCH' and a.batch_id = p_id)
          or (v_entity = 'SEMESTER' and sec.semester_id = p_id)
          or (v_entity = 'SECTION' and a.section_id = p_id)
          or (v_entity = 'SUBJECT' and a.subject_id = p_id)
        )
      order by t.specific_date desc nulls last, t.start_time
      limit 50
    ) q;
  end if;

  if v_materials > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_materials
    from (
      select jsonb_build_object(
        'id', m.id,
        'title', coalesce(m.title, 'Teaching Material'),
        'programmeName', p.name,
        'semesterName', sem.name,
        'subjectName', sub.name,
        'status', m.status
      ) as item
      from public.academic_teaching_materials m
      left join public.batches b on b.id = m.batch_id
      left join public.programmes p on p.id = m.programme_id
      left join public.semesters sem on sem.id = m.semester_id
      left join public.subjects sub on sub.id = m.subject_id
      where (
        (v_entity = 'PROGRAMME' and m.programme_id = p_id and b.campus_id = v_campus)
        or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id and b.campus_id = v_campus)
        or (v_entity = 'BATCH' and m.batch_id = p_id)
        or (v_entity = 'SEMESTER' and m.semester_id = p_id and b.campus_id = v_campus)
        or (v_entity = 'SUBJECT' and m.subject_id = p_id and b.campus_id = v_campus)
        or (v_entity = 'SECTION' and exists (
          select 1 from public.academic_teaching_material_targets mt
          where mt.material_id = m.id and mt.section_id = p_id
        ))
      )
      order by m.created_at desc nulls last
      limit 50
    ) q;
  end if;

  if v_enrolments > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_enrolments
    from (
      select jsonb_build_object(
        'id', e.id,
        'studentName', coalesce(sp.full_name, 'Student'),
        'registerNumber', sp.register_number,
        'programmeName', p.name,
        'semesterName', sem.name,
        'sectionName', sec.name,
        'status', e.status
      ) as item
      from public.student_academic_enrolments e
      join public.batches b on b.id = e.batch_id and b.campus_id = v_campus
      left join public.sections sec on sec.id = e.section_id
      left join public.student_profiles sp on sp.id = e.student_profile_id
      left join public.programmes p on p.id = e.programme_id
      left join public.semesters sem on sem.id = e.semester_id
      where (
        (v_entity = 'PROGRAMME' and e.programme_id = p_id)
        or (v_entity = 'ACADEMIC_YEAR' and b.academic_year_id = p_id)
        or (v_entity = 'BATCH' and e.batch_id = p_id)
        or (v_entity = 'SEMESTER' and e.semester_id = p_id)
        or (v_entity = 'SECTION' and e.section_id = p_id)
        or (v_entity = 'SPECIALIZATION' and e.specialization_id = p_id)
      )
      order by sp.full_name nulls last
      limit 50
    ) q;
  end if;

  if v_house_mentors > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_house_mentors
    from (
      select jsonb_build_object(
        'id', m.id,
        'facultyName', coalesce(fp.full_name, u.full_name, 'Faculty'),
        'employeeId', fp.employee_id,
        'effectiveFrom', m.effective_from
      ) as item
      from public.academic_house_mentor_assignments m
      left join public.users u on u.id = m.faculty_user_id
      left join public.faculty_profiles fp on fp.user_id = m.faculty_user_id
      where m.house_id = p_id and m.status = 'ACTIVE'
      order by m.effective_from desc
      limit 50
    ) q;
  end if;

  if v_house_students > 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_detail_house_students
    from (
      select jsonb_build_object(
        'id', a.id,
        'studentName', coalesce(sp.full_name, 'Student'),
        'registerNumber', sp.register_number
      ) as item
      from public.student_house_assignments a
      left join public.student_profiles sp on sp.id = a.student_profile_id
      where a.house_id = p_id
      order by sp.full_name nulls last
      limit 50
    ) q;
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
    ),
    'blockerDetails', jsonb_build_object(
      'facultyAssignments', v_detail_faculty,
      'classTeacherAssignments', v_detail_ct,
      'assessments', v_detail_assessments,
      'timetableEntries', v_detail_timetable,
      'teachingMaterials', v_detail_materials,
      'studentEnrolments', v_detail_enrolments,
      'houseStudents', v_detail_house_students,
      'houseMentors', v_detail_house_mentors
    )
  );
end;
$$;

comment on function public.preview_academic_setup_delete_impact(text, uuid, uuid) is
  'Read-only campus-scoped impact preview returning exact setup counts, preserved historical attendance count, scalar blocker counts, and bounded blockerDetails records for plain-English review.';

revoke all on function public.preview_academic_setup_delete_impact(text, uuid, uuid) from public, anon;
grant execute on function public.preview_academic_setup_delete_impact(text, uuid, uuid) to authenticated;

commit;
