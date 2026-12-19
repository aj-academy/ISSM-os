-- BLOCK 1 — Complete executable migration (Production: ulfpefapjpglqrqbmgxp)
-- Follow-up PR for recoverable Academic Setup Delete (soft-delete + restore).
-- Migration: 20261218180000_academic_setup_masters_admin_write.sql
-- Prerequisite: 20261218140000 already applied. Do NOT modify applied migrations.
-- Recoverable soft-delete rewrite (confirmed unapplied on Production per owner report).
-- Preferred guarded path after merge:
--   ISSM_SQL_PROJECT_REF=ulfpefapjpglqrqbmgxp
--   ISSM_SQL_PROJECT_CONFIRMATION=ulfpefapjpglqrqbmgxp
--   CONFIRM_PRODUCTION_MIGRATION=ulfpefapjpglqrqbmgxp
--   node scripts/apply-remote-migrations.mjs apply-one 20261218180000_academic_setup_masters_admin_write.sql
-- Or paste this entire file into the Production SQL editor and execute once.
-- ISSM College OS â€” Academic Setup Academics Admin write RLS + recoverable soft-delete RPCs
-- Migration: 20261218180000_academic_setup_masters_admin_write.sql
--
-- Scope:
--   1. Explicit Academics MODULE_ADMIN write (INSERT/UPDATE) on institution masters.
--   2. Reassert campus-scoped write on batches/sections.
--   3. Soft-delete columns + partial unique indexes on Academic Setup masters/houses.
--   4. SECURITY DEFINER soft_delete / restore RPCs (no table DELETE grants to authenticated).
--
-- Security:
--   - RLS remains enabled/forced.
--   - Active user + is_academic_admin() (GSA included via is_module_admin).
--   - Institution-wide masters require all-campus Academics Admin (or GSA).
--   - Campus visibility for campus-scoped rows (batch/section/house).
--   - Operational dependents block soft-delete with clear exception markers.
--   - Empty configuration-only children may be soft-cascaded in the same transaction.
--   - No physical row deletes. No faculty assignment history wipe.
--   - No student/faculty account deletion. No Admissions lead deletion.

begin;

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
-- 2) Soft-delete columns + indexes
-- ---------------------------------------------------------------------------
alter table public.programmes
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.academic_years
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.batches
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.semesters
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.sections
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.subjects
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.specializations
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

alter table public.academic_houses
  add column if not exists deleted_at timestamptz null,
  add column if not exists deleted_by uuid null references public.users (id) on delete restrict,
  add column if not exists deletion_reason text null;

create index if not exists programmes_institution_deleted_at_idx
  on public.programmes (institution_id, deleted_at);
create index if not exists academic_years_institution_deleted_at_idx
  on public.academic_years (institution_id, deleted_at);
create index if not exists batches_campus_deleted_at_idx
  on public.batches (campus_id, deleted_at);
create index if not exists semesters_institution_deleted_at_idx
  on public.semesters (institution_id, deleted_at);
create index if not exists sections_campus_deleted_at_idx
  on public.sections (campus_id, deleted_at);
create index if not exists subjects_institution_deleted_at_idx
  on public.subjects (institution_id, deleted_at);
create index if not exists specializations_institution_deleted_at_idx
  on public.specializations (institution_id, deleted_at);
create index if not exists academic_houses_campus_deleted_at_idx
  on public.academic_houses (campus_id, deleted_at);

-- ---------------------------------------------------------------------------
-- 3) Convert unique indexes to partial WHERE deleted_at IS NULL
-- ---------------------------------------------------------------------------
drop index if exists public.programmes_institution_code_uidx;
create unique index programmes_institution_code_uidx
  on public.programmes (institution_id, lower(btrim(code)))
  where deleted_at is null;

drop index if exists public.programmes_institution_name_uidx;
create unique index programmes_institution_name_uidx
  on public.programmes (institution_id, lower(btrim(name)))
  where deleted_at is null;

drop index if exists public.academic_years_institution_code_uidx;
create unique index academic_years_institution_code_uidx
  on public.academic_years (institution_id, lower(btrim(code)))
  where deleted_at is null;

drop index if exists public.batches_programme_name_uidx;
create unique index batches_programme_name_uidx
  on public.batches (programme_id, lower(btrim(name)))
  where deleted_at is null;

drop index if exists public.semesters_programme_sequence_uidx;
create unique index semesters_programme_sequence_uidx
  on public.semesters (programme_id, sequence_no)
  where deleted_at is null;

drop index if exists public.semesters_programme_name_uidx;
create unique index semesters_programme_name_uidx
  on public.semesters (programme_id, lower(btrim(name)))
  where deleted_at is null;

drop index if exists public.sections_batch_semester_name_uidx;
create unique index sections_batch_semester_name_uidx
  on public.sections (batch_id, semester_id, lower(btrim(name)))
  where deleted_at is null;

drop index if exists public.subjects_programme_code_uidx;
create unique index subjects_programme_code_uidx
  on public.subjects (programme_id, lower(btrim(code)))
  where deleted_at is null;

drop index if exists public.specializations_programme_name_uidx;
create unique index specializations_programme_name_uidx
  on public.specializations (programme_id, lower(btrim(name)))
  where deleted_at is null;

drop index if exists public.academic_houses_campus_code_lower_uidx;
create unique index academic_houses_campus_code_lower_uidx
  on public.academic_houses (campus_id, lower(code))
  where deleted_at is null;

drop index if exists public.sections_campus_batch_semester_code_uidx;
create unique index sections_campus_batch_semester_code_uidx
  on public.sections (campus_id, batch_id, semester_id, lower(btrim(code)))
  where campus_id is not null
    and code is not null
    and btrim(code) <> ''
    and deleted_at is null;

-- ---------------------------------------------------------------------------
-- 4) House protect trigger: never allow physical DELETE
-- ---------------------------------------------------------------------------
create or replace function public.protect_academic_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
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
-- 5) Institution-wide Setup gate (GSA or ACTIVE access to every ACTIVE campus)
-- ---------------------------------------------------------------------------
create or replace function public.current_app_user_can_manage_institution_academic_masters()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
  v_missing integer;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  if public.is_global_super_admin() then
    return true;
  end if;
  if not public.is_academic_admin() then
    return false;
  end if;
  if v_institution_id is null then
    return false;
  end if;

  select count(*)::int
    into v_missing
  from public.campuses c
  where c.institution_id = v_institution_id
    and c.status = 'ACTIVE'
    and not public.current_app_user_has_campus_access(c.id);

  return coalesce(v_missing, 0) = 0;
end;
$$;

comment on function public.current_app_user_can_manage_institution_academic_masters() is
  'True for GSA, or Academics Admin with ACTIVE access to every ACTIVE campus in their institution. Required for institution-wide Academic Setup soft-delete/restore.';

revoke all on function public.current_app_user_can_manage_institution_academic_masters() from public, anon;
grant execute on function public.current_app_user_can_manage_institution_academic_masters() to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Soft-delete Academic Setup RPC
-- ---------------------------------------------------------------------------
drop function if exists public.delete_academic_setup_record(text, uuid);

create or replace function public.soft_delete_academic_setup_record(
  p_entity text,
  p_id uuid,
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

  if v_entity in ('PROGRAMME', 'ACADEMIC_YEAR', 'SEMESTER', 'SUBJECT', 'SPECIALIZATION') then
    if not public.current_app_user_can_manage_institution_academic_masters() then
      raise exception 'SETUP_DELETE_INSTITUTION_SCOPE_FORBIDDEN';
    end if;
  end if;

  -- ---------------- PROGRAMME ----------------
  if v_entity = 'PROGRAMME' then
    select p.name into v_name
    from public.programmes p
    where p.id = p_id
      and p.institution_id = v_institution_id
      and p.deleted_at is null;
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

    for v_child_id in
      select s.id from public.sections s
      join public.batches b on b.id = s.batch_id
      where b.programme_id = p_id
        and s.deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, p_reason);
    end loop;
    for v_child_id in
      select id from public.subjects
      where programme_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SUBJECT', v_child_id, p_reason);
    end loop;
    for v_child_id in
      select id from public.specializations
      where programme_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SPECIALIZATION', v_child_id, p_reason);
    end loop;
    for v_child_id in
      select id from public.batches
      where programme_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('BATCH', v_child_id, p_reason);
    end loop;
    for v_child_id in
      select id from public.semesters
      where programme_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SEMESTER', v_child_id, p_reason);
    end loop;

    update public.programmes
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'PROGRAMME',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- ACADEMIC YEAR ----------------
  if v_entity = 'ACADEMIC_YEAR' then
    select y.name into v_name
    from public.academic_years y
    where y.id = p_id
      and y.institution_id = v_institution_id
      and y.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    for v_child_id in
      select id from public.batches
      where academic_year_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('BATCH', v_child_id, p_reason);
    end loop;

    update public.academic_years
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'ACADEMIC_YEAR',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- BATCH / COHORT ----------------
  if v_entity = 'BATCH' then
    select b.name, b.campus_id into v_name, v_campus_id
    from public.batches b
    where b.id = p_id
      and b.institution_id = v_institution_id
      and b.deleted_at is null;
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

    for v_child_id in
      select id from public.sections
      where batch_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, p_reason);
    end loop;

    update public.batches
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'BATCH',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- SEMESTER ----------------
  if v_entity = 'SEMESTER' then
    select s.name into v_name
    from public.semesters s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is null;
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

    for v_child_id in
      select id from public.sections
      where semester_id = p_id and deleted_at is null
    loop
      perform public.soft_delete_academic_setup_record('SECTION', v_child_id, p_reason);
    end loop;

    -- Detach optional subject semester links on active subjects (do not soft-delete subjects).
    update public.subjects
    set semester_id = null,
        updated_by = auth.uid()
    where semester_id = p_id
      and institution_id = v_institution_id
      and deleted_at is null;

    update public.semesters
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'SEMESTER',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- SECTION ----------------
  if v_entity = 'SECTION' then
    select s.name, s.campus_id into v_name, v_campus_id
    from public.sections s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is null;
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

    update public.sections
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'SECTION',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- SUBJECT ----------------
  if v_entity = 'SUBJECT' then
    select s.name into v_name
    from public.subjects s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is null;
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

    update public.subjects
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'SUBJECT',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- SPECIALIZATION ----------------
  if v_entity = 'SPECIALIZATION' then
    select s.name into v_name
    from public.specializations s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    select count(*) into v_count from public.student_academic_enrolments e where e.specialization_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_ENROLMENTS'; end if;

    update public.specializations
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'SPECIALIZATION',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  -- ---------------- HOUSE ----------------
  if v_entity = 'HOUSE' then
    select h.name, h.campus_id into v_name, v_campus_id
    from public.academic_houses h
    where h.id = p_id
      and h.institution_id = v_institution_id
      and h.deleted_at is null;
    if v_name is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
    end if;

    select count(*) into v_count from public.student_house_assignments a where a.house_id = p_id;
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_STUDENTS'; end if;
    select count(*) into v_count
    from public.academic_house_mentor_assignments a
    where a.house_id = p_id and a.status = 'ACTIVE';
    if v_count > 0 then raise exception 'SETUP_DELETE_HAS_MENTORS'; end if;

    update public.academic_houses
    set deleted_at = now(),
        deleted_by = auth.uid(),
        deletion_reason = v_reason,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is null
    returning deleted_at into v_deleted_at;
    if v_deleted_at is null then raise exception 'SETUP_DELETE_NOT_FOUND'; end if;

    return jsonb_build_object(
      'ok', true,
      'entity', 'HOUSE',
      'id', p_id,
      'name', v_name,
      'deleted_at', v_deleted_at
    );
  end if;

  raise exception 'SETUP_DELETE_ENTITY_INVALID';
end;
$$;

comment on function public.soft_delete_academic_setup_record(text, uuid, text) is
  'Soft-deletes an unused Academic Setup master/house after Academics Admin + campus/institution-scope + dependency checks. Retains the row for restore. No table DELETE grant to authenticated.';

revoke all on function public.soft_delete_academic_setup_record(text, uuid, text) from public, anon;
grant execute on function public.soft_delete_academic_setup_record(text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Restore Academic Setup RPC
-- ---------------------------------------------------------------------------
create or replace function public.restore_academic_setup_record(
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
  v_programme_id uuid;
  v_batch_id uuid;
  v_semester_id uuid;
  v_academic_year_id uuid;
  v_code text;
  v_sequence_no integer;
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
    if not public.current_app_user_can_manage_institution_academic_masters() then
      raise exception 'SETUP_RESTORE_INSTITUTION_SCOPE_FORBIDDEN';
    end if;
  end if;

  -- ---------------- PROGRAMME ----------------
  if v_entity = 'PROGRAMME' then
    select p.name, p.code into v_name, v_code
    from public.programmes p
    where p.id = p_id
      and p.institution_id = v_institution_id
      and p.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if exists (
      select 1 from public.programmes o
      where o.institution_id = v_institution_id
        and o.id <> p_id
        and o.deleted_at is null
        and (
          lower(btrim(o.code)) = lower(btrim(v_code))
          or lower(btrim(o.name)) = lower(btrim(v_name))
        )
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.programmes
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'PROGRAMME', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- ACADEMIC YEAR ----------------
  if v_entity = 'ACADEMIC_YEAR' then
    select y.name, y.code into v_name, v_code
    from public.academic_years y
    where y.id = p_id
      and y.institution_id = v_institution_id
      and y.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if exists (
      select 1 from public.academic_years o
      where o.institution_id = v_institution_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(btrim(o.code)) = lower(btrim(v_code))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.academic_years
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'ACADEMIC_YEAR', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- BATCH ----------------
  if v_entity = 'BATCH' then
    select b.name, b.campus_id, b.programme_id, b.academic_year_id
      into v_name, v_campus_id, v_programme_id, v_academic_year_id
    from public.batches b
    where b.id = p_id
      and b.institution_id = v_institution_id
      and b.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;

    if exists (
      select 1 from public.programmes p
      where p.id = v_programme_id and p.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if v_academic_year_id is not null and exists (
      select 1 from public.academic_years y
      where y.id = v_academic_year_id and y.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;

    if exists (
      select 1 from public.batches o
      where o.programme_id = v_programme_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(btrim(o.name)) = lower(btrim(v_name))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.batches
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'BATCH', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SEMESTER ----------------
  if v_entity = 'SEMESTER' then
    select s.name, s.programme_id, s.sequence_no
      into v_name, v_programme_id, v_sequence_no
    from public.semesters s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if exists (
      select 1 from public.programmes p
      where p.id = v_programme_id and p.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;

    if exists (
      select 1 from public.semesters o
      where o.programme_id = v_programme_id
        and o.id <> p_id
        and o.deleted_at is null
        and (
          o.sequence_no = v_sequence_no
          or lower(btrim(o.name)) = lower(btrim(v_name))
        )
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.semesters
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'SEMESTER', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SECTION ----------------
  if v_entity = 'SECTION' then
    select s.name, s.campus_id, s.batch_id, s.semester_id, s.code
      into v_name, v_campus_id, v_batch_id, v_semester_id, v_code
    from public.sections s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;

    if exists (
      select 1 from public.batches b
      where b.id = v_batch_id and b.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if exists (
      select 1 from public.semesters s
      where s.id = v_semester_id and s.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;

    if exists (
      select 1 from public.sections o
      where o.batch_id = v_batch_id
        and o.semester_id = v_semester_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(btrim(o.name)) = lower(btrim(v_name))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    if v_campus_id is not null
       and v_code is not null
       and btrim(v_code) <> ''
       and exists (
         select 1 from public.sections o
         where o.campus_id = v_campus_id
           and o.batch_id = v_batch_id
           and o.semester_id = v_semester_id
           and o.id <> p_id
           and o.deleted_at is null
           and o.code is not null
           and btrim(o.code) <> ''
           and lower(btrim(o.code)) = lower(btrim(v_code))
       ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.sections
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'SECTION', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SUBJECT ----------------
  if v_entity = 'SUBJECT' then
    select s.name, s.programme_id, s.semester_id, s.code
      into v_name, v_programme_id, v_semester_id, v_code
    from public.subjects s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if exists (
      select 1 from public.programmes p
      where p.id = v_programme_id and p.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;
    if v_semester_id is not null and exists (
      select 1 from public.semesters s
      where s.id = v_semester_id and s.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;

    if exists (
      select 1 from public.subjects o
      where o.programme_id = v_programme_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(btrim(o.code)) = lower(btrim(v_code))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.subjects
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'SUBJECT', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- SPECIALIZATION ----------------
  if v_entity = 'SPECIALIZATION' then
    select s.name, s.programme_id into v_name, v_programme_id
    from public.specializations s
    where s.id = p_id
      and s.institution_id = v_institution_id
      and s.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    if exists (
      select 1 from public.programmes p
      where p.id = v_programme_id and p.deleted_at is not null
    ) then
      raise exception 'SETUP_RESTORE_PARENT_DELETED';
    end if;

    if exists (
      select 1 from public.specializations o
      where o.programme_id = v_programme_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(btrim(o.name)) = lower(btrim(v_name))
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.specializations
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'SPECIALIZATION', 'id', p_id, 'name', v_name);
  end if;

  -- ---------------- HOUSE ----------------
  if v_entity = 'HOUSE' then
    select h.name, h.campus_id, h.code into v_name, v_campus_id, v_code
    from public.academic_houses h
    where h.id = p_id
      and h.institution_id = v_institution_id
      and h.deleted_at is not null;
    if v_name is null then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;
    if not public.operational_row_campus_visible(v_campus_id) then
      raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN';
    end if;

    if exists (
      select 1 from public.academic_houses o
      where o.campus_id = v_campus_id
        and o.id <> p_id
        and o.deleted_at is null
        and lower(o.code) = lower(v_code)
    ) then
      raise exception 'SETUP_RESTORE_CONFLICT';
    end if;

    update public.academic_houses
    set deleted_at = null,
        deleted_by = null,
        deletion_reason = null,
        updated_by = auth.uid()
    where id = p_id
      and institution_id = v_institution_id
      and deleted_at is not null;
    if not found then raise exception 'SETUP_RESTORE_NOT_FOUND'; end if;

    return jsonb_build_object('ok', true, 'entity', 'HOUSE', 'id', p_id, 'name', v_name);
  end if;

  raise exception 'SETUP_RESTORE_ENTITY_INVALID';
end;
$$;

comment on function public.restore_academic_setup_record(text, uuid) is
  'Restores a soft-deleted Academic Setup master/house after Academics Admin + campus/institution-scope + parent + uniqueness checks. Does not auto-restore children.';

revoke all on function public.restore_academic_setup_record(text, uuid) from public, anon;
grant execute on function public.restore_academic_setup_record(text, uuid) to authenticated;

commit;
