-- Phase 2 step 1, migration A: campus ownership for admissions and academics.
-- Awarding university is not a campus. This migration does not backfill
-- campus_id / current_campus_id from awarding university, institution, or
-- any other inferred source. Legacy NULL campus values stay NULL.
--
-- GSA versus normal staff (do not weaken this in later tasks):
--   * GLOBAL_SUPER_ADMIN has no user_campus_access row (Phase 1). RLS does
--     not read a campus cookie. is_global_super_admin() remains institution-wide
--     at the database layer. Operational campus context for GSA is enforced
--     by server services in later tasks, and by explicit p_campus_id arguments
--     on the RPCs in this migration.
--   * Normal staff see a row that HAS a campus only when
--     current_app_user_has_campus_access(row_campus) is true, which requires
--     their single ACTIVE user_campus_access campus.
--   * NULL campus rows are hidden from normal campus staff. NULL is not
--     institution-wide visibility. Legacy staff with zero ACTIVE campus rows
--     can still read existing NULL-campus business rows so this predicate
--     does not lock them out of pre-campus data.
--   * Student self-read of student_profiles (user_id = auth.uid()) is unchanged.
--     batches_select_linked / sections_select_linked still allow the caller's
--     own enrolment without user_campus_access. Faculty-linked reads of those
--     parents are campus-scoped.
--
-- Section uniqueness:
--   * sections_batch_semester_name_uidx stays. A batch belongs to one campus,
--     so ALU Section A and MUST Section A do not collide.
--   * When a section code is present, it is also unique per campus, batch, and
--     semester. Blank codes are not part of that index.
--   * Batch name uniqueness stays (programme_id, lower(btrim(name))).
--
-- Offering mapping uniqueness:
--   * Legacy NULL campus: one ACTIVE mapping per offering + awarding university.
--   * Campus-scoped: one ACTIVE mapping per offering + awarding university + campus.
--     The same offering may map to different academic objects on another campus.

-- ---------------------------------------------------------------------------
-- Columns. Nullable on purpose. No backfill updates.
-- ---------------------------------------------------------------------------
alter table public.admission_applications
  add column campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.admission_applications.campus_id is
  'Operational campus. NULL on legacy rows. Not an awarding university.';

alter table public.admission_confirmations
  add column campus_id uuid references public.campuses (id) on delete restrict,
  add column snapshot_campus_code text,
  add column snapshot_campus_name text;

comment on column public.admission_confirmations.campus_id is
  'Campus copied from the application at confirm time. NULL only for legacy rows.';
comment on column public.admission_confirmations.snapshot_campus_code is
  'Immutable historical copy of campuses.code at confirm time.';
comment on column public.admission_confirmations.snapshot_campus_name is
  'Immutable historical copy of campuses.name at confirm time.';

alter table public.admission_offering_academic_mappings
  add column campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.admission_offering_academic_mappings.campus_id is
  'Must match the referenced batch and section campus. Not copied from awarding university.';

alter table public.student_profiles
  add column current_campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.student_profiles.current_campus_id is
  'Current operational campus. NULL on legacy rows. New handover activation sets it. Not a NOT NULL column.';

alter table public.batches
  add column campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.batches.campus_id is
  'NULL on legacy rows. New batches require a campus. Immutable once dependent academic or student rows exist.';

alter table public.sections
  add column campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.sections.campus_id is
  'NULL on legacy rows. Must equal the batch campus when either side is set. Immutable once dependents exist.';

create index admission_applications_institution_campus_status_idx
  on public.admission_applications (institution_id, campus_id, status);

create index admission_confirmations_institution_campus_status_idx
  on public.admission_confirmations (institution_id, campus_id, status);

create index student_profiles_institution_current_campus_status_idx
  on public.student_profiles (institution_id, current_campus_id, status);

create index batches_institution_campus_programme_idx
  on public.batches (institution_id, campus_id, programme_id);

create index sections_campus_batch_semester_idx
  on public.sections (campus_id, batch_id, semester_id);

create unique index sections_campus_batch_semester_code_uidx
  on public.sections (campus_id, batch_id, semester_id, lower(btrim(code)))
  where campus_id is not null
    and code is not null
    and btrim(code) <> '';

drop index if exists public.admission_offering_academic_mappings_active_offering_univ_uidx;

create unique index admission_offering_academic_mappings_active_legacy_campus_uidx
  on public.admission_offering_academic_mappings (admission_program_offering_id, awarding_university_id)
  where status = 'ACTIVE'
    and awarding_university_id is not null
    and campus_id is null;

create unique index admission_offering_academic_mappings_active_campus_uidx
  on public.admission_offering_academic_mappings (
    admission_program_offering_id,
    awarding_university_id,
    campus_id
  )
  where status = 'ACTIVE'
    and awarding_university_id is not null
    and campus_id is not null;

-- ---------------------------------------------------------------------------
-- RLS visibility helper. Fail closed. Not a GSA campus cookie.
-- ---------------------------------------------------------------------------
create or replace function public.operational_row_campus_visible(p_campus_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_active_campus_rows integer;
begin
  if public.is_global_super_admin() then
    return true;
  end if;

  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;

  if p_campus_id is not null then
    return public.current_app_user_has_campus_access(p_campus_id);
  end if;

  select count(*)
    into v_active_campus_rows
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = public.current_app_user_institution_id()
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now());

  return v_active_campus_rows = 0;
end;
$$;

comment on function public.operational_row_campus_visible(uuid) is
  'GSA: institution-wide, including NULL campus rows. Campus staff: only rows whose campus equals their single ACTIVE campus. NULL campus rows are hidden from campus staff and remain visible to legacy staff with no ACTIVE campus row. NULL is not broad visibility.';

revoke all on function public.operational_row_campus_visible(uuid) from public, anon;
grant execute on function public.operational_row_campus_visible(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Parent campus guards. No awarding-university inference.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_application_campus_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.campus_id is null then
    return new;
  end if;
  if not exists (
    select 1
    from public.campuses campus
    where campus.id = new.campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_application_campus_institution() from public, anon, authenticated;

drop trigger if exists admission_applications_enforce_campus on public.admission_applications;
create trigger admission_applications_enforce_campus
before insert or update of campus_id, institution_id on public.admission_applications
for each row execute function public.enforce_application_campus_institution();

create or replace function public.enforce_student_current_campus_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.current_campus_id is null then
    return new;
  end if;
  if not exists (
    select 1
    from public.campuses campus
    where campus.id = new.current_campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_student_current_campus_institution() from public, anon, authenticated;

drop trigger if exists student_profiles_enforce_current_campus on public.student_profiles;
create trigger student_profiles_enforce_current_campus
before insert or update of current_campus_id, institution_id on public.student_profiles
for each row execute function public.enforce_student_current_campus_institution();

create or replace function public.enforce_batch_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and new.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if tg_op = 'UPDATE' and new.campus_id is distinct from old.campus_id then
    if exists (
      select 1 from public.sections section where section.batch_id = old.id
      union all
      select 1 from public.student_academic_enrolments enrolment where enrolment.batch_id = old.id
      union all
      select 1 from public.faculty_assignments assignment where assignment.batch_id = old.id
      union all
      select 1 from public.admission_offering_academic_mappings mapping where mapping.batch_id = old.id
      union all
      select 1 from public.admission_student_handovers handover where handover.academic_batch_id = old.id
    ) then
      raise exception 'CAMPUS_IMMUTABLE';
    end if;
  end if;

  if new.campus_id is not null and not exists (
    select 1
    from public.campuses campus
    where campus.id = new.campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_batch_campus() from public, anon, authenticated;

drop trigger if exists batches_enforce_campus on public.batches;
create trigger batches_enforce_campus
before insert or update of campus_id, institution_id on public.batches
for each row execute function public.enforce_batch_campus();

create or replace function public.enforce_section_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_campus uuid;
begin
  select batch.campus_id
    into v_batch_campus
  from public.batches batch
  where batch.id = new.batch_id;

  if tg_op = 'INSERT' and v_batch_campus is not null and new.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if tg_op = 'UPDATE' and new.campus_id is distinct from old.campus_id then
    if exists (
      select 1 from public.student_academic_enrolments enrolment where enrolment.section_id = old.id
      union all
      select 1 from public.faculty_assignments assignment where assignment.section_id = old.id
      union all
      select 1 from public.admission_offering_academic_mappings mapping where mapping.section_id = old.id
      union all
      select 1 from public.admission_student_handovers handover where handover.academic_section_id = old.id
    ) then
      raise exception 'CAMPUS_IMMUTABLE';
    end if;
  end if;

  if new.campus_id is distinct from v_batch_campus then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if new.campus_id is not null and not exists (
    select 1
    from public.campuses campus
    where campus.id = new.campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_section_campus() from public, anon, authenticated;

drop trigger if exists sections_enforce_campus on public.sections;
create trigger sections_enforce_campus
before insert or update of campus_id, batch_id, institution_id on public.sections
for each row execute function public.enforce_section_campus();

-- Handover check: enrolment section campus equals student current campus.
-- Both NULL stays valid for legacy rows. One side NULL is not a match.
create or replace function public.enforce_enrolment_section_student_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_section_campus uuid;
  v_student_campus uuid;
begin
  select section.campus_id
    into v_section_campus
  from public.sections section
  where section.id = new.section_id;

  select profile.current_campus_id
    into v_student_campus
  from public.student_profiles profile
  where profile.id = new.student_profile_id;

  if v_section_campus is distinct from v_student_campus then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_enrolment_section_student_campus() from public, anon, authenticated;

drop trigger if exists student_academic_enrolments_enforce_section_campus
  on public.student_academic_enrolments;
create trigger student_academic_enrolments_enforce_section_campus
before insert or update of section_id, student_profile_id
on public.student_academic_enrolments
for each row execute function public.enforce_enrolment_section_student_campus();

-- Confirm path: confirm_admission inserts a confirmation. This trigger copies
-- admission_applications.campus_id onto the confirmation and snapshots
-- campuses.code / campuses.name. It does not read awarding university.
create or replace function public.admission_confirmations_require_application_campus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application_campus uuid;
  v_code text;
  v_name text;
  v_status text;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;

  select application.campus_id
    into v_application_campus
  from public.admission_applications application
  where application.id = new.application_id
    and application.institution_id = new.institution_id;

  if new.campus_id is null then
    new.campus_id := v_application_campus;
  elsif v_application_campus is distinct from new.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if new.campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  select campus.code, campus.name, campus.status
    into v_code, v_name, v_status
  from public.campuses campus
  where campus.id = new.campus_id
    and campus.institution_id = new.institution_id;

  if v_code is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  if not public.is_global_super_admin()
     and public.current_app_user_campus_id() is distinct from new.campus_id then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  new.snapshot_campus_code := v_code;
  new.snapshot_campus_name := v_name;
  return new;
end;
$$;

comment on function public.admission_confirmations_require_application_campus() is
  'confirm_admission insert path. Copies application campus and snapshots campus code and name. CAMPUS_REQUIRED when the application campus is null. Does not map awarding university to campus.';

revoke all on function public.admission_confirmations_require_application_campus()
  from public, anon, authenticated;

drop trigger if exists admission_confirmations_require_application_campus
  on public.admission_confirmations;
create trigger admission_confirmations_require_application_campus
before insert on public.admission_confirmations
for each row execute function public.admission_confirmations_require_application_campus();

create or replace function public.admission_confirmations_protect_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.admission_number is distinct from old.admission_number
       or new.application_id is distinct from old.application_id
       or new.applicant_id is distinct from old.applicant_id
       or new.admission_program_offering_id is distinct from old.admission_program_offering_id
       or new.accepted_offer_id is distinct from old.accepted_offer_id
       or new.selection_decision_id is distinct from old.selection_decision_id
       or new.confirmed_at is distinct from old.confirmed_at
       or new.confirmed_by is distinct from old.confirmed_by
       or new.snapshot_offer_number is distinct from old.snapshot_offer_number
       or new.snapshot_application_number is distinct from old.snapshot_application_number
       or new.campus_id is distinct from old.campus_id
       or new.snapshot_campus_code is distinct from old.snapshot_campus_code
       or new.snapshot_campus_name is distinct from old.snapshot_campus_name
    then
      raise exception 'ADMISSIONS_VALIDATION: confirmation core fields are immutable';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.admission_confirmations_protect_immutable()
  from public, anon, authenticated;

create or replace function public.admission_offering_academic_mappings_assert_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offering public.admission_program_offerings%rowtype;
  v_batch public.batches%rowtype;
  v_semester public.semesters%rowtype;
  v_section public.sections%rowtype;
  v_univ public.admission_awarding_universities%rowtype;
begin
  select * into v_offering
  from public.admission_program_offerings
  where id = new.admission_program_offering_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: programme offering was not found';
  end if;
  if new.programme_id is distinct from v_offering.programme_id then
    raise exception 'ADMISSIONS_VALIDATION: mapping programme must match offering programme';
  end if;

  if new.awarding_university_id is not null then
    select * into v_univ
    from public.admission_awarding_universities
    where id = new.awarding_university_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: awarding university was not found';
    end if;
    if not exists (
      select 1
      from public.admission_program_offering_universities mapped
      where mapped.admission_program_offering_id = new.admission_program_offering_id
        and mapped.awarding_university_id = new.awarding_university_id
        and mapped.institution_id = new.institution_id
        and mapped.status = 'ACTIVE'
    ) then
      raise exception 'ADMISSIONS_VALIDATION: awarding university is not mapped to this offering';
    end if;
  end if;

  select * into v_batch
  from public.batches
  where id = new.batch_id
    and institution_id = new.institution_id;
  if not found or v_batch.programme_id is distinct from new.programme_id then
    raise exception 'ADMISSIONS_VALIDATION: batch does not belong to the offering programme';
  end if;
  if v_batch.status <> 'ACTIVE' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: inactive batches cannot be mapped';
  end if;

  select * into v_semester
  from public.semesters
  where id = new.semester_id
    and institution_id = new.institution_id;
  if not found or v_semester.programme_id is distinct from new.programme_id then
    raise exception 'ADMISSIONS_VALIDATION: semester does not belong to the offering programme';
  end if;

  select * into v_section
  from public.sections
  where id = new.section_id
    and institution_id = new.institution_id;
  if not found
     or v_section.batch_id is distinct from new.batch_id
     or v_section.semester_id is distinct from new.semester_id then
    raise exception 'ADMISSIONS_VALIDATION: section is incompatible with batch and semester';
  end if;

  if v_batch.campus_id is distinct from v_section.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if tg_op = 'INSERT' and new.campus_id is null then
    new.campus_id := v_batch.campus_id;
  end if;
  if new.campus_id is distinct from v_batch.campus_id
     or new.campus_id is distinct from v_section.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if new.campus_id is not null and not exists (
    select 1
    from public.campuses campus
    where campus.id = new.campus_id
      and campus.institution_id = new.institution_id
  ) then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_offering_academic_mappings_assert_hierarchy()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared handover core. Same external arguments. Campus comes from the
-- confirmation, which the confirm path copied from the application.
-- ---------------------------------------------------------------------------
create or replace function public._finalize_admission_student_handover_core(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_map public.admission_offering_academic_mappings%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_user public.users%rowtype;
  v_student public.student_profiles%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_full_name text;
  v_student_created boolean := false;
  v_enrol_created boolean := false;
  v_handover_exists boolean := false;
  v_campus_status text;
  v_section_campus uuid;
  v_batch_campus uuid;
  v_enrolment_section_campus uuid;
begin
  if v_inst is null or auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be handed over';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_conf.campus_id is null then
    if v_handover_exists and v_handover.status = 'COMPLETED' then
      return v_handover;
    end if;
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if not public.is_global_super_admin()
     and public.current_app_user_campus_id() is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select campus.status
    into v_campus_status
  from public.campuses campus
  where campus.id = v_conf.campus_id
    and campus.institution_id = v_inst;
  if v_campus_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_campus_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  if v_app.awarding_university_id is distinct from v_conf.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: application awarding university does not match confirmation';
  end if;
  if v_app.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  select * into v_map
  from public.admission_offering_academic_mappings
  where admission_program_offering_id = v_conf.admission_program_offering_id
    and awarding_university_id = v_conf.awarding_university_id
    and institution_id = v_inst
    and status = 'ACTIVE'
    and campus_id = v_conf.campus_id
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select section.campus_id
    into v_section_campus
  from public.sections section
  where section.id = v_map.section_id
    and section.institution_id = v_inst;
  select batch.campus_id
    into v_batch_campus
  from public.batches batch
  where batch.id = v_map.batch_id
    and batch.institution_id = v_inst;
  if v_section_campus is distinct from v_conf.campus_id
     or v_batch_campus is distinct from v_conf.campus_id
     or v_map.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_user
  from public.users
  where id = p_user_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: resolved user was not found in this institution';
  end if;
  if v_user.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: resolved user is not ACTIVE';
  end if;

  if v_applicant.user_id is null then
    update public.admission_applicants
    set user_id = p_user_id,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_applicant.id
      and institution_id = v_inst;
  elsif v_applicant.user_id is distinct from p_user_id then
    raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
  end if;

  v_full_name := btrim(concat_ws(' ',
    v_applicant.first_name,
    nullif(v_applicant.middle_name, ''),
    v_applicant.last_name
  ));

  select * into v_student
  from public.student_profiles
  where user_id = p_user_id
  for update;

  if found then
    if v_student.institution_id is distinct from v_inst then
      raise exception 'ADMISSIONS_VALIDATION: CROSS_INSTITUTION_IDENTITY';
    end if;
    if lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_applicant.email))
       and lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_user.email)) then
      if lower(btrim(coalesce(v_user.email, ''))) is distinct from lower(btrim(v_applicant.email)) then
        raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
      end if;
    end if;
    if v_student.current_campus_id is not null
       and v_student.current_campus_id is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_student.current_campus_id is null then
      update public.student_profiles
      set current_campus_id = v_conf.campus_id,
          updated_by = auth.uid(),
          updated_at = now()
      where id = v_student.id
        and institution_id = v_inst
        and current_campus_id is null
      returning * into v_student;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, current_campus_id, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', v_conf.campus_id, auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  if v_student.current_campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_enrol
  from public.student_academic_enrolments
  where student_profile_id = v_student.id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;

  if found then
    if v_enrol.programme_id is distinct from v_map.programme_id
       or v_enrol.batch_id is distinct from v_map.batch_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
    select section.campus_id
      into v_enrolment_section_campus
    from public.sections section
    where section.id = v_enrol.section_id;
    if v_enrolment_section_campus is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_enrol.awarding_university_id is null then
      update public.student_academic_enrolments
      set awarding_university_id = v_conf.awarding_university_id,
          updated_at = now()
      where id = v_enrol.id
        and institution_id = v_inst
      returning * into v_enrol;
    elsif v_enrol.awarding_university_id is distinct from v_conf.awarding_university_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
  else
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id,
      semester_id, section_id, awarding_university_id, status, effective_from,
      created_by
    ) values (
      v_inst, v_student.id, v_map.programme_id, v_map.batch_id,
      v_map.semester_id, v_map.section_id, v_conf.awarding_university_id,
      'ACTIVE', current_date,
      auth.uid()
    )
    returning * into v_enrol;
    v_enrol_created := true;
  end if;

  if not v_handover_exists then
    insert into public.admission_student_handovers (
      institution_id, admission_confirmation_id, application_id, applicant_id,
      user_id, resolved_user_id, student_profile_id, admission_program_offering_id, programme_id,
      academic_batch_id, academic_semester_id, academic_section_id,
      academic_enrollment_id, status, started_at, completed_at,
      attempt_count, last_attempt_at,
      created_by, updated_by
    ) values (
      v_inst, p_confirmation_id, v_conf.application_id, v_conf.applicant_id,
      p_user_id, p_user_id, v_student.id, v_conf.admission_program_offering_id, v_map.programme_id,
      v_map.batch_id, v_map.semester_id, v_map.section_id,
      v_enrol.id, 'COMPLETED', now(), now(),
      1, now(),
      auth.uid(), auth.uid()
    )
    returning * into v_handover;
  else
    update public.admission_student_handovers
    set user_id = p_user_id,
        resolved_user_id = coalesce(resolved_user_id, p_user_id),
        student_profile_id = v_student.id,
        programme_id = v_map.programme_id,
        academic_batch_id = v_map.batch_id,
        academic_semester_id = v_map.semester_id,
        academic_section_id = v_map.section_id,
        academic_enrollment_id = v_enrol.id,
        status = 'COMPLETED',
        failure_code = null,
        failure_reason = null,
        failed_at = null,
        started_at = coalesce(started_at, now()),
        completed_at = now(),
        last_attempt_at = now(),
        attempt_count = greatest(coalesce(attempt_count, 0), 1),
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_handover.id
      and institution_id = v_inst
    returning * into v_handover;
  end if;

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values
    (v_inst, v_handover.id, 'HANDOVER_STARTED', null, auth.uid()),
    (
      v_inst, v_handover.id,
      case when v_student_created then 'STUDENT_PROFILE_CREATED' else 'STUDENT_PROFILE_REUSED' end,
      v_student.register_number, auth.uid()
    ),
    (
      v_inst, v_handover.id,
      case when v_enrol_created then 'ACADEMIC_ENROLLMENT_CREATED' else 'ACADEMIC_ENROLLMENT_REUSED' end,
      null, auth.uid()
    ),
    (v_inst, v_handover.id, 'HANDOVER_COMPLETED', null, auth.uid());

  perform public.admissions_crm_write_required_audit(
    'STUDENT_HANDOVER_COMPLETED',
    'ADMISSION_STUDENT_HANDOVER',
    v_handover.id,
    null,
    jsonb_build_object(
      'id', v_handover.id,
      'confirmation_id', v_handover.admission_confirmation_id,
      'user_id', v_handover.user_id,
      'student_profile_id', v_handover.student_profile_id,
      'academic_enrollment_id', v_handover.academic_enrollment_id,
      'awarding_university_id', v_conf.awarding_university_id,
      'campus_id', v_conf.campus_id,
      'status', v_handover.status,
      'actor_user_id', auth.uid()
    )
  );

  return v_handover;
end;
$$;

revoke all on function public._finalize_admission_student_handover_core(uuid, uuid, text)
  from public, anon, authenticated;

comment on function public._finalize_admission_student_handover_core(uuid, uuid, text) is
  'Internal handover finalize. New activation requires confirmation.campus_id and sets student_profiles.current_campus_id from that campus. Section and batch campus must equal it. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- Academics handover RPCs. Old unscoped signatures are removed.
-- p_campus_id is required. Non-GSA: it must equal current_app_user_campus_id().
-- GSA: it must be an ACTIVE campus in the caller institution. No default campus.
-- NULL campus rows and other campuses are excluded.
-- ---------------------------------------------------------------------------
create or replace function public._academics_activate_admission_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_campus_id uuid
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_map_id uuid;
  v_section_campus uuid;
  v_handover public.admission_student_handovers%rowtype;
  v_expected_user_id uuid;
  v_result public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
    and campus_id = p_campus_id
    and campus_id is not null;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.campus_id is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ACADEMICS_VALIDATION: only CONFIRMED admissions can be activated';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ACADEMICS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select mapping.id, section.campus_id
    into v_map_id, v_section_campus
  from public.admission_offering_academic_mappings mapping
  join public.sections section
    on section.id = mapping.section_id
   and section.institution_id = mapping.institution_id
  where mapping.admission_program_offering_id = v_conf.admission_program_offering_id
    and mapping.awarding_university_id = v_conf.awarding_university_id
    and mapping.institution_id = v_inst
    and mapping.status = 'ACTIVE'
  limit 1;
  if v_map_id is null then
    raise exception 'ACADEMICS_VALIDATION: Admissions academic mapping is required before activation';
  end if;
  if v_section_campus is distinct from p_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: applicant was not found';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst;

  if found then
    if v_handover.status in ('NEEDS_REVIEW', 'FAILED')
       or coalesce(v_handover.failure_code, '') like 'IDENTITY_%' then
      raise exception 'ACADEMICS_VALIDATION: Student identity or handover requires Admissions review';
    end if;
    if v_handover.status not in ('COMPLETED', 'PENDING', 'NEEDS_RETRY') then
      raise exception 'ACADEMICS_VALIDATION: Handover is not ready for academic activation';
    end if;
    v_expected_user_id := coalesce(v_handover.resolved_user_id, v_handover.user_id, v_applicant.user_id);
  else
    v_expected_user_id := v_applicant.user_id;
  end if;

  if v_expected_user_id is null then
    raise exception 'ACADEMICS_VALIDATION: Admissions identity resolution is required before activation';
  end if;
  if p_user_id is not null and p_user_id is distinct from v_expected_user_id then
    raise exception 'ACADEMICS_VALIDATION: resolved student identity does not match Admissions';
  end if;

  if found and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  v_result := public._finalize_admission_student_handover_core(
    p_confirmation_id,
    v_expected_user_id,
    p_register_number
  );

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values (
    v_inst,
    v_result.id,
    'HANDOVER_ACTIVATED_BY_ACADEMICS',
    'activated_by_module=ACADEMICS',
    auth.uid()
  );

  return v_result;
end;
$$;

revoke all on function public._academics_activate_admission_handover(uuid, uuid, text, uuid)
  from public, anon, authenticated;

-- Deployed Academics UI still calls the 3-argument signature. Keep it callable
-- and fail closed. It must not activate a student without a campus.
create or replace function public.academics_finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'CAMPUS_REQUIRED';
end;
$$;

revoke all on function public.academics_finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.academics_finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;

create or replace function public.academics_finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_campus_id uuid
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
begin
  return public._academics_activate_admission_handover(
    p_confirmation_id,
    p_user_id,
    p_register_number,
    p_campus_id
  );
end;
$$;

revoke all on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid)
  from public, anon;
grant execute on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid)
  to authenticated;

comment on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid) is
  'Academics activation. Args: confirmation id, user id, register number, campus id. p_campus_id must equal the confirmation campus. Non-GSA p_campus_id must equal current_app_user_campus_id(). Errors: ACADEMICS_FORBIDDEN, ACADEMICS_NOT_FOUND, ACADEMICS_VALIDATION, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH.';

-- Deployed list call has no campus argument. Fail closed instead of listing
-- every campus or removing the function the current UI calls.
create or replace function public.academics_list_admission_handovers(
  p_workspace_status text default null,
  p_search text default null,
  p_programme_id uuid default null,
  p_confirmed_from date default null,
  p_confirmed_to date default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  total_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'CAMPUS_REQUIRED';
end;
$$;

revoke all on function public.academics_list_admission_handovers(text, text, uuid, date, date, integer, integer)
  from public, anon;
grant execute on function public.academics_list_admission_handovers(text, text, uuid, date, date, integer, integer)
  to authenticated;

create or replace function public.academics_list_admission_handovers(
  p_campus_id uuid,
  p_workspace_status text default null,
  p_search text default null,
  p_programme_id uuid default null,
  p_confirmed_from date default null,
  p_confirmed_to date default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  total_count bigint,
  campus_id uuid,
  awarding_university_name text,
  section_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_status text := nullif(upper(btrim(coalesce(p_workspace_status, ''))), '');
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  if v_status is not null
     and v_status not in ('AWAITING_SETUP', 'READY', 'ACTIVATED', 'EXCEPTIONS') then
    raise exception 'ACADEMICS_VALIDATION: invalid workspace status filter';
  end if;

  return query
  with base as (
    select
      c.id as confirmation_id,
      h.id as handover_id,
      coalesce(
        nullif(btrim(c.snapshot_applicant_name), ''),
        btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
      ) as student_name,
      c.admission_number,
      coalesce(c.snapshot_application_number, app.application_number) as application_number,
      a.email,
      a.mobile,
      coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
      coalesce(
        nullif(btrim(c.snapshot_programme_name), ''),
        p.name,
        o.name
      ) as programme_name,
      (c.confirmed_at at time zone 'UTC')::date as admission_date,
      c.status as admission_status,
      h.status as handover_status,
      (m.id is not null) as mapping_present,
      coalesce(ay.name, ay.code, b.code) as academic_year_label,
      sem.name as semester_name,
      sec.name as section_name,
      null::text as specialization_name,
      h.student_profile_id,
      h.failure_code,
      h.failure_reason,
      h.last_attempt_at,
      coalesce(h.resolved_user_id, h.user_id, a.user_id) as trusted_user_id,
      c.campus_id,
      coalesce(
        nullif(btrim(c.snapshot_awarding_university_name), ''),
        univ.name
      ) as awarding_university_name,
      coalesce(h.academic_section_id, m.section_id) as section_id,
      case
        when public.academics_admission_handover_workspace_status(
          c.status,
          m.id is not null,
          h.status,
          h.failure_code
        ) = 'READY'
         and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
          then 'EXCEPTIONS'
        else public.academics_admission_handover_workspace_status(
          c.status,
          m.id is not null,
          h.status,
          h.failure_code
        )
      end as workspace_status
    from public.admission_confirmations c
    join public.admission_applicants a
      on a.id = c.applicant_id
     and a.institution_id = c.institution_id
    join public.admission_applications app
      on app.id = c.application_id
     and app.institution_id = c.institution_id
    join public.admission_program_offerings o
      on o.id = c.admission_program_offering_id
     and o.institution_id = c.institution_id
    left join public.admission_student_handovers h
      on h.admission_confirmation_id = c.id
     and h.institution_id = c.institution_id
    left join public.admission_offering_academic_mappings m
      on m.admission_program_offering_id = c.admission_program_offering_id
     and m.institution_id = c.institution_id
     and m.status = 'ACTIVE'
     and m.campus_id = c.campus_id
     and m.awarding_university_id is not distinct from c.awarding_university_id
    left join public.programmes p
      on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
    left join public.batches b
      on b.id = coalesce(h.academic_batch_id, m.batch_id)
    left join public.academic_years ay
      on ay.id = b.academic_year_id
    left join public.semesters sem
      on sem.id = coalesce(h.academic_semester_id, m.semester_id)
    left join public.sections sec
      on sec.id = coalesce(h.academic_section_id, m.section_id)
    left join public.admission_awarding_universities univ
      on univ.id = c.awarding_university_id
     and univ.institution_id = c.institution_id
    where c.institution_id = v_inst
      and c.status = 'CONFIRMED'
      and c.campus_id = p_campus_id
      and c.campus_id is not null
      and (p_programme_id is null or coalesce(h.programme_id, m.programme_id, o.programme_id) = p_programme_id)
      and (p_confirmed_from is null or (c.confirmed_at at time zone 'UTC')::date >= p_confirmed_from)
      and (p_confirmed_to is null or (c.confirmed_at at time zone 'UTC')::date <= p_confirmed_to)
      and (
        v_search is null
        or c.admission_number ilike '%' || v_search || '%'
        or coalesce(c.snapshot_application_number, app.application_number) ilike '%' || v_search || '%'
        or coalesce(c.snapshot_applicant_name, '') ilike '%' || v_search || '%'
        or a.email ilike '%' || v_search || '%'
        or coalesce(a.mobile, '') ilike '%' || v_search || '%'
        or a.first_name ilike '%' || v_search || '%'
        or a.last_name ilike '%' || v_search || '%'
      )
  ),
  filtered as (
    select *
    from base b
    where v_status is null or b.workspace_status = v_status
  ),
  counted as (
    select count(*)::bigint as total_count from filtered
  )
  select
    f.confirmation_id,
    f.handover_id,
    f.student_name,
    f.admission_number,
    f.application_number,
    f.email,
    f.mobile,
    f.programme_id,
    f.programme_name,
    f.admission_date,
    f.admission_status,
    f.handover_status,
    f.workspace_status,
    f.mapping_present,
    f.academic_year_label,
    f.semester_name,
    f.section_name,
    f.specialization_name,
    f.student_profile_id,
    f.failure_code,
    f.failure_reason,
    f.last_attempt_at,
    case
      when f.workspace_status = 'ACTIVATED' then 'Activated in Academics'
      when f.workspace_status = 'READY' then 'Ready for academic activation'
      when f.workspace_status = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when f.workspace_status = 'EXCEPTIONS' and f.trusted_user_id is null
        then 'Admissions identity resolution is required before activation'
      when f.workspace_status = 'EXCEPTIONS'
        then coalesce(nullif(btrim(f.failure_reason), ''), 'Handover requires review')
      else 'Review required'
    end as readiness_summary,
    c.total_count,
    f.campus_id,
    f.awarding_university_name,
    f.section_id
  from filtered f
  cross join counted c
  order by
    case f.workspace_status
      when 'EXCEPTIONS' then 0
      when 'AWAITING_SETUP' then 1
      when 'READY' then 2
      else 3
    end,
    f.admission_date desc nulls last,
    f.student_name asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer)
  from public, anon;
grant execute on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer)
  to authenticated;

comment on function public.academics_list_admission_handovers(uuid, text, text, uuid, date, date, integer, integer) is
  'Campus-scoped Academics handover list. p_campus_id is required and is not defaulted. Wrong-campus and NULL campus confirmations are excluded. Errors: ACADEMICS_FORBIDDEN, ACADEMICS_VALIDATION, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN.';

-- Deployed detail call has no campus argument. Fail closed. A missing campus
-- is not returned as a row from another campus.
create or replace function public.academics_get_admission_handover(
  p_confirmation_id uuid
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  linked_user_id uuid,
  resolved_user_id uuid,
  register_number_preview text,
  can_activate boolean,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  mapping_note text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'CAMPUS_REQUIRED';
end;
$$;

revoke all on function public.academics_get_admission_handover(uuid)
  from public, anon;
grant execute on function public.academics_get_admission_handover(uuid)
  to authenticated;

create or replace function public.academics_get_admission_handover(
  p_confirmation_id uuid,
  p_campus_id uuid
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  linked_user_id uuid,
  resolved_user_id uuid,
  register_number_preview text,
  can_activate boolean,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  mapping_note text,
  campus_id uuid,
  awarding_university_name text,
  section_id uuid,
  handover_user_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  return query
  select
    c.id as confirmation_id,
    h.id as handover_id,
    coalesce(
      nullif(btrim(c.snapshot_applicant_name), ''),
      btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
    ) as student_name,
    c.admission_number,
    coalesce(c.snapshot_application_number, app.application_number) as application_number,
    a.email,
    a.mobile,
    coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
    coalesce(
      nullif(btrim(c.snapshot_programme_name), ''),
      p.name,
      o.name
    ) as programme_name,
    (c.confirmed_at at time zone 'UTC')::date as admission_date,
    c.status as admission_status,
    h.status as handover_status,
    case
      when public.academics_admission_handover_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code
      ) = 'READY'
       and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
        then 'EXCEPTIONS'
      else public.academics_admission_handover_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code
      )
    end as workspace_status,
    (m.id is not null) as mapping_present,
    coalesce(ay.name, ay.code, b.code) as academic_year_label,
    sem.name as semester_name,
    sec.name as section_name,
    null::text as specialization_name,
    h.student_profile_id,
    a.user_id as linked_user_id,
    h.resolved_user_id,
    replace(c.admission_number, 'ISSM-ADMNO-', 'ISSM-REG-') as register_number_preview,
    (
      c.status = 'CONFIRMED'
      and m.id is not null
      and coalesce(h.resolved_user_id, h.user_id, a.user_id) is not null
      and (
        h.id is null
        or (
          h.status in ('PENDING', 'NEEDS_RETRY')
          and coalesce(h.failure_code, '') not like 'IDENTITY_%'
        )
      )
    ) as can_activate,
    h.failure_code,
    h.failure_reason,
    h.last_attempt_at,
    case
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'ACTIVATED' then 'Activated in Academics'
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'READY' then 'Ready for academic activation'
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
        then 'Admissions identity resolution is required before activation'
      else coalesce(nullif(btrim(h.failure_reason), ''), 'Handover requires Admissions review')
    end as readiness_summary,
    case
      when m.id is not null then
        'This academic mapping applies to this admissions intake and may affect other students from the same intake.'
      else
        'Academic mapping for this admissions intake has not been completed. Contact Admissions Admin to configure this intake.'
    end as mapping_note,
    c.campus_id,
    coalesce(
      nullif(btrim(c.snapshot_awarding_university_name), ''),
      univ.name
    ) as awarding_university_name,
    coalesce(h.academic_section_id, m.section_id) as section_id,
    h.user_id as handover_user_id
  from public.admission_confirmations c
  join public.admission_applicants a
    on a.id = c.applicant_id
   and a.institution_id = c.institution_id
  join public.admission_applications app
    on app.id = c.application_id
   and app.institution_id = c.institution_id
  join public.admission_program_offerings o
    on o.id = c.admission_program_offering_id
   and o.institution_id = c.institution_id
  left join public.admission_student_handovers h
    on h.admission_confirmation_id = c.id
   and h.institution_id = c.institution_id
  left join public.admission_offering_academic_mappings m
    on m.admission_program_offering_id = c.admission_program_offering_id
   and m.institution_id = c.institution_id
   and m.status = 'ACTIVE'
   and m.campus_id = c.campus_id
   and m.awarding_university_id is not distinct from c.awarding_university_id
  left join public.programmes p
    on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
  left join public.batches b
    on b.id = coalesce(h.academic_batch_id, m.batch_id)
  left join public.academic_years ay
    on ay.id = b.academic_year_id
  left join public.semesters sem
    on sem.id = coalesce(h.academic_semester_id, m.semester_id)
  left join public.sections sec
    on sec.id = coalesce(h.academic_section_id, m.section_id)
  left join public.admission_awarding_universities univ
    on univ.id = c.awarding_university_id
   and univ.institution_id = c.institution_id
  where c.id = p_confirmation_id
    and c.institution_id = v_inst
    and c.campus_id = p_campus_id
    and c.campus_id is not null;
end;
$$;

revoke all on function public.academics_get_admission_handover(uuid, uuid)
  from public, anon;
grant execute on function public.academics_get_admission_handover(uuid, uuid)
  to authenticated;

comment on function public.academics_get_admission_handover(uuid, uuid) is
  'Campus-scoped Academics handover detail. Args: confirmation id, campus id. Wrong-campus and NULL campus rows return no row. Errors: ACADEMICS_FORBIDDEN, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN.';

-- ---------------------------------------------------------------------------
-- Operational parent RLS. Role checks stay. Campus predicate is ANDed.
-- ---------------------------------------------------------------------------
drop policy if exists admission_applications_select_reader on public.admission_applications;
create policy admission_applications_select_reader
  on public.admission_applications
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_reader()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_applications_insert_writer on public.admission_applications;
create policy admission_applications_insert_writer
  on public.admission_applications
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_applications_update_writer on public.admission_applications;
create policy admission_applications_update_writer
  on public.admission_applications
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.operational_row_campus_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_confirmations_select_reader on public.admission_confirmations;
create policy admission_confirmations_select_reader
  on public.admission_confirmations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_reader()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_confirmations_insert_manager on public.admission_confirmations;
create policy admission_confirmations_insert_manager
  on public.admission_confirmations for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_confirmations_update_manager on public.admission_confirmations;
create policy admission_confirmations_update_manager
  on public.admission_confirmations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.operational_row_campus_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_select on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_select
  on public.admission_offering_academic_mappings for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_write on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_write
  on public.admission_offering_academic_mappings for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists admission_offering_academic_mappings_update on public.admission_offering_academic_mappings;
create policy admission_offering_academic_mappings_update
  on public.admission_offering_academic_mappings for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.operational_row_campus_visible(campus_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists student_profiles_select_own_or_super_admin on public.student_profiles;
create policy student_profiles_select_own_or_super_admin
on public.student_profiles
for select
to authenticated
using (
  (
    user_id = auth.uid()
    and public.current_app_user_is_active()
  )
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
    and public.operational_row_campus_visible(current_campus_id)
  )
);

drop policy if exists student_profiles_write_super_admin on public.student_profiles;
create policy student_profiles_write_super_admin
on public.student_profiles
for all
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(current_campus_id)
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists student_profiles_select_coordinator_scoped on public.student_profiles;
create policy student_profiles_select_coordinator_scoped
on public.student_profiles
for select
to authenticated
using (
  public.is_faculty_coordinator()
  and institution_id = public.current_app_user_institution_id()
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
  public.faculty_can_access_student(id)
  and public.operational_row_campus_visible(current_campus_id)
);

drop policy if exists batches_select_admin_or_coordinator on public.batches;
create policy batches_select_admin_or_coordinator
on public.batches for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists batches_write_super_admin on public.batches;
create policy batches_write_super_admin
on public.batches for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(campus_id)
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists batches_select_admissions_staff on public.batches;
create policy batches_select_admissions_staff
  on public.batches
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists batches_select_placement_operator on public.batches;
create policy batches_select_placement_operator
  on public.batches
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
    and public.operational_row_campus_visible(campus_id)
  );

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
);

drop policy if exists sections_select_admin_or_coordinator on public.sections;
create policy sections_select_admin_or_coordinator
on public.sections for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_super_admin() or public.is_faculty_coordinator())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists sections_write_super_admin on public.sections;
create policy sections_write_super_admin
on public.sections for all to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(campus_id)
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists sections_select_admissions_staff on public.sections;
create policy sections_select_admissions_staff
  on public.sections
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and public.operational_row_campus_visible(campus_id)
  );

drop policy if exists sections_select_placement_operator on public.sections;
create policy sections_select_placement_operator
  on public.sections
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
    and public.operational_row_campus_visible(campus_id)
  );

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
);

-- Staff and lead-convert application create must store campus on insert.
-- A later update cannot stamp campus_id: campus staff cannot see a NULL campus row.
-- The previous 3-argument call derives the actor campus. A missing campus fails closed.
-- The 4-argument call is what the application service uses, including Global Super Admin.
create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid,
  p_campus_id uuid
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_applications%rowtype;
  v_number text;
  v_univ_id uuid := p_awarding_university_id;
  v_mapped_count integer;
  v_only_univ uuid;
  v_campus_status text;
begin
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null or p_applicant_id is null or p_admission_program_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  select campus.status
    into v_campus_status
  from public.campuses campus
  where campus.id = p_campus_id
    and campus.institution_id = v_inst;
  if v_campus_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_campus_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;
  if not public.is_global_super_admin()
     and public.current_app_user_campus_id() is distinct from p_campus_id then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  select count(*)::int
  into v_mapped_count
  from public.admission_program_offering_universities m
  join public.admission_awarding_universities u
    on u.id = m.awarding_university_id
   and u.institution_id = m.institution_id
  where m.institution_id = v_inst
    and m.admission_program_offering_id = p_admission_program_offering_id
    and m.status = 'ACTIVE'
    and u.status = 'ACTIVE';

  if v_mapped_count = 0 then
    v_univ_id := null;
  elsif v_mapped_count = 1 then
    select m.awarding_university_id
    into v_only_univ
    from public.admission_program_offering_universities m
    join public.admission_awarding_universities u
      on u.id = m.awarding_university_id
     and u.institution_id = m.institution_id
    where m.institution_id = v_inst
      and m.admission_program_offering_id = p_admission_program_offering_id
      and m.status = 'ACTIVE'
      and u.status = 'ACTIVE'
    limit 1;
    v_univ_id := coalesce(v_univ_id, v_only_univ);
  elsif v_univ_id is null then
    raise exception 'ADMISSIONS_VALIDATION: select an awarding university for this programme offering';
  end if;

  if v_univ_id is not null
     and not public.admission_awarding_university_allowed_for_offering(
       v_inst, p_admission_program_offering_id, v_univ_id
     ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  v_number := public.admissions_next_application_number(v_inst);

  insert into public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    awarding_university_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by,
    campus_id
  ) values (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_univ_id,
    v_number,
    'DRAFT',
    null,
    auth.uid(),
    auth.uid(),
    p_campus_id
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_CREATED',
    'ADMISSION_APPLICATION',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'applicant_id', v_row.applicant_id,
      'admission_program_offering_id', v_row.admission_program_offering_id,
      'awarding_university_id', v_row.awarding_university_id,
      'campus_id', v_row.campus_id,
      'status', v_row.status
    )
  );

  return v_row;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campus uuid := public.current_app_user_campus_id();
begin
  if v_campus is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  return public.create_admission_application(
    p_applicant_id,
    p_admission_program_offering_id,
    p_awarding_university_id,
    v_campus
  );
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Read-only reconciliation. Counts and one sample id. No updates.
-- ---------------------------------------------------------------------------
create or replace function public.campus_admissions_academic_scope_reconciliation()
returns table (
  gap_kind text,
  row_count bigint,
  sample_id uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_global_super_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    'applications_without_campus'::text,
    (select count(*)::bigint
      from public.admission_applications application
      where application.institution_id = v_inst
        and application.campus_id is null),
    (select application.id
      from public.admission_applications application
      where application.institution_id = v_inst
        and application.campus_id is null
      limit 1)
  union all
  select
    'confirmations_without_campus'::text,
    (select count(*)::bigint
      from public.admission_confirmations confirmation
      where confirmation.institution_id = v_inst
        and confirmation.campus_id is null),
    (select confirmation.id
      from public.admission_confirmations confirmation
      where confirmation.institution_id = v_inst
        and confirmation.campus_id is null
      limit 1)
  union all
  select
    'student_profiles_without_current_campus'::text,
    (select count(*)::bigint
      from public.student_profiles profile
      where profile.institution_id = v_inst
        and profile.current_campus_id is null),
    (select profile.id
      from public.student_profiles profile
      where profile.institution_id = v_inst
        and profile.current_campus_id is null
      limit 1)
  union all
  select
    'batches_without_campus'::text,
    (select count(*)::bigint
      from public.batches batch
      where batch.institution_id = v_inst
        and batch.campus_id is null),
    (select batch.id
      from public.batches batch
      where batch.institution_id = v_inst
        and batch.campus_id is null
      limit 1)
  union all
  select
    'sections_without_campus'::text,
    (select count(*)::bigint
      from public.sections section
      where section.institution_id = v_inst
        and section.campus_id is null),
    (select section.id
      from public.sections section
      where section.institution_id = v_inst
        and section.campus_id is null
      limit 1)
  union all
  select
    'offering_mappings_campus_disagrees'::text,
    (select count(*)::bigint
      from public.admission_offering_academic_mappings mapping
      join public.batches batch on batch.id = mapping.batch_id
      join public.sections section on section.id = mapping.section_id
      where mapping.institution_id = v_inst
        and (
          mapping.campus_id is distinct from batch.campus_id
          or mapping.campus_id is distinct from section.campus_id
          or batch.campus_id is distinct from section.campus_id
        )),
    (select mapping.id
      from public.admission_offering_academic_mappings mapping
      join public.batches batch on batch.id = mapping.batch_id
      join public.sections section on section.id = mapping.section_id
      where mapping.institution_id = v_inst
        and (
          mapping.campus_id is distinct from batch.campus_id
          or mapping.campus_id is distinct from section.campus_id
          or batch.campus_id is distinct from section.campus_id
        )
      limit 1);
end;
$$;

comment on function public.campus_admissions_academic_scope_reconciliation() is
  'Read-only gap report for the caller institution. No updates and no awarding-university inference. gap_kind, row_count, sample_id.';

revoke all on function public.campus_admissions_academic_scope_reconciliation() from public, anon;
grant execute on function public.campus_admissions_academic_scope_reconciliation() to authenticated;
