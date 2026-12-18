-- BLOCK 1 — Complete executable migration (Production: ulfpefapjpglqrqbmgxp)
-- PR: https://github.com/aj-academy/ISSM-os/pull/459
-- Migration: 20261218180000_academic_setup_masters_admin_write.sql
-- Prerequisite: 20261218140000 already applied. Do NOT modify applied migrations.
-- Preferred guarded path after merge:
--   ISSM_SQL_PROJECT_REF=ulfpefapjpglqrqbmgxp
--   ISSM_SQL_PROJECT_CONFIRMATION=ulfpefapjpglqrqbmgxp
--   CONFIRM_PRODUCTION_MIGRATION=ulfpefapjpglqrqbmgxp
--   node scripts/apply-remote-migrations.mjs apply-one 20261218180000_academic_setup_masters_admin_write.sql
-- Or paste this entire file into the Production SQL editor and execute once.

-- ISSM College OS — Academic Setup Academics Admin write RLS + permanent delete RPCs
-- Migration: 20261218180000_academic_setup_masters_admin_write.sql
--
-- Scope:
--   1. Explicit Academics MODULE_ADMIN write (INSERT/UPDATE) on institution masters.
--   2. Reassert campus-scoped write on batches/sections.
--   3. Narrow SECURITY DEFINER RPCs for permanent Academic Setup deletion.
--      Authenticated callers do NOT receive table-level DELETE grants.
--
-- Security:
--   - RLS remains enabled/forced.
--   - Active user + is_academic_admin() (GSA included via is_module_admin).
--   - Institution match; campus visibility for campus-scoped rows.
--   - Operational dependents block deletion with clear exception markers.
--   - Empty configuration-only children may be removed inside the same transaction.
--   - No student/faculty account deletion. No Admissions lead deletion.

-- ---------------------------------------------------------------------------
-- 1) Institution-master write policies (INSERT/UPDATE remain via FOR ALL write policies)
-- ---------------------------------------------------------------------------
drop policy if exists programmes_write_super_admin on public.programmes;
create policy programmes_write_super_admin
on public.programmes for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists programmes_write_academic_admin on public.programmes;
create policy programmes_write_academic_admin
on public.programmes for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

drop policy if exists academic_years_write_super_admin on public.academic_years;
create policy academic_years_write_super_admin
on public.academic_years for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists academic_years_write_academic_admin on public.academic_years;
create policy academic_years_write_academic_admin
on public.academic_years for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

drop policy if exists semesters_write_super_admin on public.semesters;
create policy semesters_write_super_admin
on public.semesters for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists semesters_write_academic_admin on public.semesters;
create policy semesters_write_academic_admin
on public.semesters for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

drop policy if exists subjects_write_super_admin on public.subjects;
create policy subjects_write_super_admin
on public.subjects for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists subjects_write_academic_admin on public.subjects;
create policy subjects_write_academic_admin
on public.subjects for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

drop policy if exists specializations_write_super_admin on public.specializations;
create policy specializations_write_super_admin
on public.specializations for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists specializations_write_academic_admin on public.specializations;
create policy specializations_write_academic_admin
on public.specializations for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

drop policy if exists batches_write_academic_admin_campus on public.batches;
create policy batches_write_academic_admin_campus
on public.batches for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists sections_write_academic_admin_campus on public.sections;
create policy sections_write_academic_admin_campus
on public.sections for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists batches_write_super_admin on public.batches;
create policy batches_write_super_admin
on public.batches for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists sections_write_super_admin on public.sections;
create policy sections_write_super_admin
on public.sections for all to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

-- ---------------------------------------------------------------------------
-- 2) House protect trigger: allow controlled deletes only from delete RPC
-- ---------------------------------------------------------------------------
create or replace function public.protect_academic_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('issm.allow_academic_house_delete', true), '') = '1' then
      return old;
    end if;
    raise exception 'HOUSE_DELETE_FORBIDDEN';
  end if;
  if new.code is distinct from old.code then
    raise exception 'HOUSE_CODE_IMMUTABLE';
  end if;
  if new.campus_id is distinct from old.campus_id
     or new.institution_id is distinct from old.institution_id then
    raise exception 'CAMPUS_IMMUTABLE';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) Permanent Academic Setup delete RPC
-- ---------------------------------------------------------------------------
create or replace function public.delete_academic_setup_record(
  p_entity text,
  p_id uuid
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

  -- ---------------- PROGRAMME ----------------
  if v_entity = 'PROGRAMME' then
    select p.name into v_name
    from public.programmes p
    where p.id = p_id and p.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.programme_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.academic_assessments x where x.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_count from public.academic_attendance_sessions x where x.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
    select count(*) into v_count from public.academic_teaching_materials x where x.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count from public.admission_program_offerings x where x.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;
    select count(*) into v_count from public.admission_leads x where x.programme_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;

    -- Remove empty config children (deepest first).
    for v_child_id in
      select s.id from public.sections s
      join public.batches b on b.id = s.batch_id
      where b.programme_id = p_id
    loop
      perform public.delete_academic_setup_record('SECTION', v_child_id);
    end loop;
    for v_child_id in select id from public.subjects where programme_id = p_id
    loop
      perform public.delete_academic_setup_record('SUBJECT', v_child_id);
    end loop;
    for v_child_id in select id from public.specializations where programme_id = p_id
    loop
      perform public.delete_academic_setup_record('SPECIALIZATION', v_child_id);
    end loop;
    for v_child_id in select id from public.batches where programme_id = p_id
    loop
      perform public.delete_academic_setup_record('BATCH', v_child_id);
    end loop;
    for v_child_id in select id from public.semesters where programme_id = p_id
    loop
      perform public.delete_academic_setup_record('SEMESTER', v_child_id);
    end loop;

    delete from public.faculty_assignments where programme_id = p_id and status <> 'ACTIVE';
    delete from public.user_role_scopes where programme_id = p_id;
    delete from public.academic_document_requirements where programme_id = p_id;
    delete from public.programmes where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'PROGRAMME', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- ACADEMIC YEAR ----------------
  if v_entity = 'ACADEMIC_YEAR' then
    select y.name into v_name
    from public.academic_years y
    where y.id = p_id and y.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    for v_child_id in select id from public.batches where academic_year_id = p_id
    loop
      perform public.delete_academic_setup_record('BATCH', v_child_id);
    end loop;
    delete from public.academic_document_requirements where academic_year_id = p_id;
    delete from public.academic_years where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'ACADEMIC_YEAR', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- BATCH / COHORT ----------------
  if v_entity = 'BATCH' then
    select b.name, b.campus_id into v_name, v_campus_id
    from public.batches b
    where b.id = p_id and b.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.batch_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.academic_assessments x where x.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_count from public.academic_attendance_sessions x where x.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
    select count(*) into v_count from public.academic_teaching_materials x where x.batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count from public.admission_student_handovers x where x.academic_batch_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;

    for v_child_id in select id from public.sections where batch_id = p_id
    loop
      perform public.delete_academic_setup_record('SECTION', v_child_id);
    end loop;

    delete from public.faculty_assignments where batch_id = p_id and status <> 'ACTIVE';
    delete from public.user_role_scopes where batch_id = p_id;
    delete from public.academic_document_requirements where batch_id = p_id;
    delete from public.batches where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'BATCH', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SEMESTER ----------------
  if v_entity = 'SEMESTER' then
    select s.name into v_name
    from public.semesters s
    where s.id = p_id and s.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.semester_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.semester_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.academic_assessments x where x.semester_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_count from public.academic_attendance_sessions x where x.semester_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
    select count(*) into v_count from public.academic_teaching_materials x where x.semester_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;

    for v_child_id in select id from public.sections where semester_id = p_id
    loop
      perform public.delete_academic_setup_record('SECTION', v_child_id);
    end loop;
    -- Detach optional subject semester links rather than blocking unused subjects.
    update public.subjects set semester_id = null, updated_by = auth.uid()
    where semester_id = p_id and institution_id = v_institution_id;

    delete from public.faculty_assignments where semester_id = p_id and status <> 'ACTIVE';
    delete from public.user_role_scopes where semester_id = p_id;
    delete from public.academic_document_requirements where semester_id = p_id;
    delete from public.semesters where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'SEMESTER', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SECTION ----------------
  if v_entity = 'SECTION' then
    select s.name, s.campus_id into v_name, v_campus_id
    from public.sections s
    where s.id = p_id and s.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;
    select count(*) into v_count from public.faculty_assignments a where a.section_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count
    from public.section_class_teacher_assignments c
    where c.section_id = p_id and c.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_CLASS_TEACHER'; end if;
    select count(*) into v_count from public.academic_assessments x where x.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_count from public.academic_attendance_sessions x where x.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
    select count(*) into v_count
    from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where a.section_id = p_id and t.status <> 'ARCHIVED';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_TIMETABLE'; end if;
    select count(*) into v_count from public.academic_teaching_material_targets x where x.section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count from public.admission_student_handovers x where x.academic_section_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ADMISSIONS'; end if;

    delete from public.timetable_entries t
    using public.faculty_assignments a
    where a.id = t.faculty_assignment_id and a.section_id = p_id and t.status = 'ARCHIVED';
    delete from public.faculty_assignments where section_id = p_id and status <> 'ACTIVE';
    delete from public.section_class_teacher_assignments where section_id = p_id;
    delete from public.user_role_scopes where section_id = p_id;
    delete from public.academic_document_requirements where section_id = p_id;
    delete from public.sections where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'SECTION', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SUBJECT ----------------
  if v_entity = 'SUBJECT' then
    select s.name into v_name
    from public.subjects s
    where s.id = p_id and s.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count from public.faculty_assignments a where a.subject_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSIGNMENTS'; end if;
    select count(*) into v_count from public.academic_assessments x where x.subject_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'; end if;
    select count(*) into v_count from public.academic_attendance_sessions x where x.subject_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
    select count(*) into v_count from public.academic_teaching_materials x where x.subject_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MATERIALS'; end if;
    select count(*) into v_count
    from public.timetable_entries t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where a.subject_id = p_id and t.status <> 'ARCHIVED';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_TIMETABLE'; end if;

    delete from public.timetable_entries t
    using public.faculty_assignments a
    where a.id = t.faculty_assignment_id and a.subject_id = p_id and t.status = 'ARCHIVED';
    delete from public.faculty_assignments where subject_id = p_id and status <> 'ACTIVE';
    delete from public.academic_subject_syllabi where subject_id = p_id;
    delete from public.subjects where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'SUBJECT', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SPECIALIZATION ----------------
  if v_entity = 'SPECIALIZATION' then
    select s.name into v_name
    from public.specializations s
    where s.id = p_id and s.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.specialization_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;

    delete from public.specializations where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'SPECIALIZATION', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- HOUSE ----------------
  if v_entity = 'HOUSE' then
    select h.name, h.campus_id into v_name, v_campus_id
    from public.academic_houses h
    where h.id = p_id and h.institution_id = v_institution_id;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    -- Any student house history (active or closed) blocks permanent deletion.
    select count(*) into v_count from public.student_house_assignments a where a.house_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_STUDENTS'; end if;
    -- Active mentors block; closed mentor rows are configuration history and may be cleared.
    select count(*) into v_count
    from public.academic_house_mentor_assignments a
    where a.house_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MENTORS'; end if;

    perform set_config('issm.allow_academic_house_delete', '1', true);
    delete from public.academic_house_mentor_assignments where house_id = p_id and status = 'CLOSED';
    delete from public.academic_houses where id = p_id and institution_id = v_institution_id;
    if not found then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    return jsonb_build_object('ok', true, 'entity', 'HOUSE', 'id', p_id, 'name', v_name);
  end if;

  raise exception 'SETUP_DELETE_ENTITY_INVALID';
end;
$$;

comment on function public.delete_academic_setup_record(text, uuid) is
  'Permanently deletes an unused Academic Setup master/house after Academics Admin + campus + dependency checks. No table DELETE grant to authenticated.';

revoke all on function public.delete_academic_setup_record(text, uuid) from public, anon;
grant execute on function public.delete_academic_setup_record(text, uuid) to authenticated;
