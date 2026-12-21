-- BLOCK 1 — Production apply (ulfpefapjpglqrqbmgxp)
-- Do NOT re-run 20261218180000. It is already applied and registered.
-- Migration: 20261218200000_academic_setup_single_campus_admin_soft_delete.sql
-- Effect: campus-wise Academic Setup delete/restore. Shared masters are hidden
-- for the selected campus only. Do not apply until this PR is reviewed.
--
-- 20261218180000 is already applied. Do not edit or re-run it.
-- 20261218200000 is not applied. This file replaces the unapplied draft that
-- only widened institution-level permission.
--
-- Shared masters (programmes, academic years, semesters, subjects,
-- specializations) stay one institution row. Deleting them for a campus writes
-- academic_setup_campus_removals for that campus only and does not set
-- deleted_at on the shared row.
-- Campus-owned rows (batches, sections, academic houses) soft-delete only when
-- their campus_id equals the selected campus.
-- Every delete/restore requires p_campus_id and GSA-assigned campus membership.

begin;

create table if not exists public.academic_setup_campus_removals (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  campus_id uuid not null references public.campuses (id) on delete restrict,
  entity text not null,
  entity_id uuid not null,
  deleted_at timestamptz,
  deleted_by uuid references public.users (id) on delete restrict,
  deletion_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_setup_campus_removals_entity_check check (
    entity in ('PROGRAMME', 'ACADEMIC_YEAR', 'SEMESTER', 'SUBJECT', 'SPECIALIZATION')
  ),
  constraint academic_setup_campus_removals_unique unique (campus_id, entity, entity_id)
);

create index if not exists academic_setup_campus_removals_campus_active_idx
  on public.academic_setup_campus_removals (campus_id, entity)
  where deleted_at is not null;

alter table public.academic_setup_campus_removals enable row level security;
alter table public.academic_setup_campus_removals force row level security;

drop policy if exists academic_setup_campus_removals_select on public.academic_setup_campus_removals;
create policy academic_setup_campus_removals_select
on public.academic_setup_campus_removals
for select
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and public.current_app_user_has_campus_access(campus_id)
);

revoke all on table public.academic_setup_campus_removals from public, anon;
grant select on table public.academic_setup_campus_removals to authenticated;

create or replace function public.current_app_user_can_manage_institution_academic_masters()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  if public.is_global_super_admin() then
    return true;
  end if;
  return public.is_academic_admin()
    and public.current_app_user_institution_id() is not null;
end;
$$;

comment on function public.current_app_user_can_manage_institution_academic_masters() is
  'True for an active GSA or Academics Admin. Campus targeting is enforced separately by p_campus_id membership checks.';

revoke all on function public.current_app_user_can_manage_institution_academic_masters() from public, anon;
grant execute on function public.current_app_user_can_manage_institution_academic_masters() to authenticated;

create or replace function public.assert_academic_setup_target_campus(p_campus_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
begin
  if p_campus_id is null then
    raise exception 'SETUP_DELETE_CAMPUS_REQUIRED';
  end if;
  if v_institution_id is null then
    raise exception 'SETUP_DELETE_FORBIDDEN';
  end if;
  if not exists (
    select 1
    from public.campuses c
    where c.id = p_campus_id
      and c.institution_id = v_institution_id
      and c.status = 'ACTIVE'
  ) then
    raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
  end if;
  if not public.current_app_user_has_campus_access(p_campus_id) then
    raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
  end if;
  return p_campus_id;
end;
$$;

revoke all on function public.assert_academic_setup_target_campus(uuid) from public, anon;
grant execute on function public.assert_academic_setup_target_campus(uuid) to authenticated;

create or replace function public.hide_academic_setup_master_for_campus(
  p_entity text,
  p_id uuid,
  p_campus_id uuid,
  p_reason text
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
  v_deleted_at timestamptz;
begin
  insert into public.academic_setup_campus_removals (
    institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
  ) values (
    v_institution_id, p_campus_id, p_entity, p_id, now(), auth.uid(), p_reason, now()
  )
  on conflict (campus_id, entity, entity_id) do update
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = excluded.deletion_reason,
        updated_at = now()
    where public.academic_setup_campus_removals.deleted_at is null
  returning deleted_at into v_deleted_at;

  if v_deleted_at is null then
    select r.deleted_at into v_deleted_at
    from public.academic_setup_campus_removals r
    where r.campus_id = p_campus_id
      and r.entity = p_entity
      and r.entity_id = p_id
      and r.deleted_at is not null;
  end if;
  if v_deleted_at is null then
    raise exception 'SETUP_DELETE_NOT_FOUND';
  end if;
  return v_deleted_at;
end;
$$;

revoke all on function public.hide_academic_setup_master_for_campus(text, uuid, uuid, text) from public, anon, authenticated;

drop function if exists public.soft_delete_academic_setup_record(text, uuid, text);
drop function if exists public.restore_academic_setup_record(text, uuid);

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
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;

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
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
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
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;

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
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ATTENDANCE'; end if;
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

comment on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) is
  'Campus-wise Academic Setup delete. Shared masters are hidden for p_campus_id only. Campus-owned rows soft-delete only when campus_id matches. Requires Academics Admin and assigned campus membership.';

revoke all on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) from public, anon;
grant execute on function public.soft_delete_academic_setup_record(text, uuid, uuid, text) to authenticated;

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
    return jsonb_build_object('ok', true, 'entity', v_entity, 'id', p_id, 'name', v_name, 'campus_id', v_campus, 'shared', true);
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
    return jsonb_build_object('ok', true, 'entity', 'BATCH', 'id', p_id, 'name', v_name, 'campus_id', v_campus, 'shared', false);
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
  'Restores a campus-wise Academic Setup removal. Shared masters restore only the selected campus hide. Campus-owned rows restore only that campus row.';

revoke all on function public.restore_academic_setup_record(text, uuid, uuid) from public, anon;
grant execute on function public.restore_academic_setup_record(text, uuid, uuid) to authenticated;

-- Convert any globally soft-deleted shared masters left by 20261218180000 into
-- per-campus hides. The shared row stays in place for Admissions FKs and for the
-- other campus until that campus restores independently.
insert into public.academic_setup_campus_removals (
  institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
)
select p.institution_id, c.id, 'PROGRAMME', p.id, p.deleted_at, p.deleted_by, p.deletion_reason, now()
from public.programmes p
join public.campuses c on c.institution_id = p.institution_id and c.status = 'ACTIVE'
where p.deleted_at is not null
on conflict (campus_id, entity, entity_id) do nothing;

insert into public.academic_setup_campus_removals (
  institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
)
select y.institution_id, c.id, 'ACADEMIC_YEAR', y.id, y.deleted_at, y.deleted_by, y.deletion_reason, now()
from public.academic_years y
join public.campuses c on c.institution_id = y.institution_id and c.status = 'ACTIVE'
where y.deleted_at is not null
on conflict (campus_id, entity, entity_id) do nothing;

insert into public.academic_setup_campus_removals (
  institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
)
select s.institution_id, c.id, 'SEMESTER', s.id, s.deleted_at, s.deleted_by, s.deletion_reason, now()
from public.semesters s
join public.campuses c on c.institution_id = s.institution_id and c.status = 'ACTIVE'
where s.deleted_at is not null
on conflict (campus_id, entity, entity_id) do nothing;

insert into public.academic_setup_campus_removals (
  institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
)
select s.institution_id, c.id, 'SUBJECT', s.id, s.deleted_at, s.deleted_by, s.deletion_reason, now()
from public.subjects s
join public.campuses c on c.institution_id = s.institution_id and c.status = 'ACTIVE'
where s.deleted_at is not null
on conflict (campus_id, entity, entity_id) do nothing;

insert into public.academic_setup_campus_removals (
  institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
)
select s.institution_id, c.id, 'SPECIALIZATION', s.id, s.deleted_at, s.deleted_by, s.deletion_reason, now()
from public.specializations s
join public.campuses c on c.institution_id = s.institution_id and c.status = 'ACTIVE'
where s.deleted_at is not null
on conflict (campus_id, entity, entity_id) do nothing;

update public.programmes
set deleted_at = null, deleted_by = null, deletion_reason = null
where deleted_at is not null;

update public.academic_years
set deleted_at = null, deleted_by = null, deletion_reason = null
where deleted_at is not null;

update public.semesters
set deleted_at = null, deleted_by = null, deletion_reason = null
where deleted_at is not null;

update public.subjects
set deleted_at = null, deleted_by = null, deletion_reason = null
where deleted_at is not null;

update public.specializations
set deleted_at = null, deleted_by = null, deletion_reason = null
where deleted_at is not null;

commit;
