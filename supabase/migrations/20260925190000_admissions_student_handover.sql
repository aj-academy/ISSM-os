-- ISSM College OS
-- Admissions Phase 9: Student Creation + Academics Handover.
-- Additive only. Stacked on Phase 8.
-- Reuses public.users, public.student_profiles, public.programmes,
-- public.batches, public.semesters, public.sections, public.student_academic_enrolments.
-- Does NOT create admissions_students / academic_students / placement_students.
-- Does NOT create Placement participation records.
-- Intake ≠ Academic Batch: mapping is explicit configuration.

-- ---------------------------------------------------------------------------
-- Applicant → canonical User link
-- ---------------------------------------------------------------------------
alter table public.admission_applicants
  add column if not exists user_id uuid references public.users (id) on delete restrict;

comment on column public.admission_applicants.user_id is
  'Optional link to canonical public.users. Set during/after student handover. Same institution required.';

create unique index if not exists admission_applicants_user_id_uidx
  on public.admission_applicants (user_id)
  where user_id is not null;

create or replace function public.admission_applicants_assert_user_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_inst uuid;
begin
  if new.user_id is null then
    return new;
  end if;
  select institution_id into v_user_inst
  from public.users
  where id = new.user_id;
  if v_user_inst is null then
    raise exception 'ADMISSIONS_VALIDATION: linked user was not found';
  end if;
  if v_user_inst is distinct from new.institution_id then
    raise exception 'ADMISSIONS_VALIDATION: applicant cannot link to a cross-institution user';
  end if;
  return new;
end;
$$;

revoke all on function public.admission_applicants_assert_user_institution()
  from public, anon, authenticated;

drop trigger if exists admission_applicants_assert_user_institution
  on public.admission_applicants;
create trigger admission_applicants_assert_user_institution
before insert or update of user_id, institution_id
on public.admission_applicants
for each row execute function public.admission_applicants_assert_user_institution();

create or replace function public.admission_applicants_protect_user_after_handover()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and old.user_id is not null
     and new.user_id is distinct from old.user_id
     and exists (
       select 1
       from public.admission_student_handovers h
       join public.admission_applications a
         on a.id = h.application_id
        and a.institution_id = h.institution_id
       where a.applicant_id = old.id
         and h.institution_id = old.institution_id
         and h.status = 'COMPLETED'
     ) then
    raise exception 'ADMISSIONS_VALIDATION: applicant user link is locked after completed handover';
  end if;
  return new;
end;
$$;

revoke all on function public.admission_applicants_protect_user_after_handover()
  from public, anon, authenticated;

-- Trigger created after handovers table exists.

-- ---------------------------------------------------------------------------
-- Offering → Academic placement mapping (batch + semester + section)
-- ---------------------------------------------------------------------------
create table public.admission_offering_academic_mappings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_offering_academic_mappings_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_offering_academic_mappings_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  )
);

comment on table public.admission_offering_academic_mappings is
  'Explicit Admission offering → Academics batch/semester/section mapping. Intake is not auto-batch.';

create unique index admission_offering_academic_mappings_id_institution_uidx
  on public.admission_offering_academic_mappings (id, institution_id);
create unique index admission_offering_academic_mappings_active_offering_uidx
  on public.admission_offering_academic_mappings (admission_program_offering_id)
  where status = 'ACTIVE';
create index admission_offering_academic_mappings_institution_idx
  on public.admission_offering_academic_mappings (institution_id, status);

create trigger admission_offering_academic_mappings_set_updated_at
before update on public.admission_offering_academic_mappings
for each row execute function public.set_updated_at();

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

  return new;
end;
$$;

revoke all on function public.admission_offering_academic_mappings_assert_hierarchy()
  from public, anon, authenticated;

create trigger admission_offering_academic_mappings_assert_hierarchy
before insert or update on public.admission_offering_academic_mappings
for each row execute function public.admission_offering_academic_mappings_assert_hierarchy();

alter table public.admission_offering_academic_mappings enable row level security;
alter table public.admission_offering_academic_mappings force row level security;
revoke all on table public.admission_offering_academic_mappings from public, anon, authenticated;
grant select, insert, update on table public.admission_offering_academic_mappings to authenticated;

create policy admission_offering_academic_mappings_select
  on public.admission_offering_academic_mappings for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_offering_academic_mappings_write
  on public.admission_offering_academic_mappings for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_offering_academic_mappings_update
  on public.admission_offering_academic_mappings for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_student_handovers
-- ---------------------------------------------------------------------------
create table public.admission_student_handovers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_confirmation_id uuid not null
    references public.admission_confirmations (id) on delete restrict,
  application_id uuid not null references public.admission_applications (id) on delete restrict,
  applicant_id uuid not null references public.admission_applicants (id) on delete restrict,
  user_id uuid references public.users (id) on delete restrict,
  student_profile_id uuid references public.student_profiles (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  programme_id uuid references public.programmes (id) on delete restrict,
  academic_batch_id uuid references public.batches (id) on delete restrict,
  academic_semester_id uuid references public.semesters (id) on delete restrict,
  academic_section_id uuid references public.sections (id) on delete restrict,
  academic_enrollment_id uuid
    references public.student_academic_enrolments (id) on delete restrict,
  status text not null default 'PENDING',
  failure_code text,
  failure_reason text,
  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_student_handovers_confirmation_institution_fkey
    foreign key (admission_confirmation_id, institution_id)
    references public.admission_confirmations (id, institution_id)
    on delete restrict,
  constraint admission_student_handovers_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict,
  constraint admission_student_handovers_status_check check (
    status in ('PENDING', 'COMPLETED', 'FAILED', 'NEEDS_REVIEW')
  ),
  constraint admission_student_handovers_completed_consistency_check check (
    (
      status = 'COMPLETED'
      and user_id is not null
      and student_profile_id is not null
      and academic_enrollment_id is not null
      and completed_at is not null
    )
    or (status is distinct from 'COMPLETED')
  )
);

comment on table public.admission_student_handovers is
  'Traceability from CONFIRMED admission to canonical users/student_profiles/enrolments.';

create unique index admission_student_handovers_id_institution_uidx
  on public.admission_student_handovers (id, institution_id);
create unique index admission_student_handovers_confirmation_uidx
  on public.admission_student_handovers (admission_confirmation_id);
create unique index admission_student_handovers_completed_confirmation_uidx
  on public.admission_student_handovers (admission_confirmation_id)
  where status = 'COMPLETED';
create index admission_student_handovers_institution_status_idx
  on public.admission_student_handovers (institution_id, status);

create trigger admission_student_handovers_set_updated_at
before update on public.admission_student_handovers
for each row execute function public.set_updated_at();

drop trigger if exists admission_applicants_protect_user_after_handover
  on public.admission_applicants;
create trigger admission_applicants_protect_user_after_handover
before update of user_id on public.admission_applicants
for each row execute function public.admission_applicants_protect_user_after_handover();

alter table public.admission_student_handovers enable row level security;
alter table public.admission_student_handovers force row level security;
revoke all on table public.admission_student_handovers from public, anon, authenticated;
grant select, insert, update on table public.admission_student_handovers to authenticated;

create policy admission_student_handovers_select
  on public.admission_student_handovers for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_student_handovers_insert
  on public.admission_student_handovers for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

create policy admission_student_handovers_update
  on public.admission_student_handovers for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_student_handover_events
-- ---------------------------------------------------------------------------
create table public.admission_student_handover_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  handover_id uuid not null
    references public.admission_student_handovers (id) on delete restrict,
  event_type text not null,
  reason text,
  remarks text,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_student_handover_events_handover_institution_fkey
    foreign key (handover_id, institution_id)
    references public.admission_student_handovers (id, institution_id)
    on delete restrict,
  constraint admission_student_handover_events_type_not_blank check (
    length(btrim(event_type)) > 0
  )
);

comment on table public.admission_student_handover_events is
  'Append-only student handover history.';

create index admission_student_handover_events_handover_idx
  on public.admission_student_handover_events (handover_id, performed_at desc);

alter table public.admission_student_handover_events enable row level security;
alter table public.admission_student_handover_events force row level security;
revoke all on table public.admission_student_handover_events from public, anon, authenticated;
grant select, insert on table public.admission_student_handover_events to authenticated;

create policy admission_student_handover_events_select
  on public.admission_student_handover_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_student_handover_events_insert
  on public.admission_student_handover_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_confirmation_manager()
  );

-- ---------------------------------------------------------------------------
-- Narrow SECURITY DEFINER: create/reuse student + enrolment for confirmed admission
-- Does not weaken general Academics CRUD — only callable by confirmation managers
-- with a valid CONFIRMED admission + mapping + resolved user.
-- ---------------------------------------------------------------------------
create or replace function public.finalize_admission_student_handover(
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
  v_offering public.admission_program_offerings%rowtype;
  v_map public.admission_offering_academic_mappings%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_user public.users%rowtype;
  v_student public.student_profiles%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_full_name text;
  v_student_created boolean := false;
  v_enrol_created boolean := false;
  v_handover_exists boolean := false;
begin
  if not public.is_admissions_confirmation_manager() then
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

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  select * into v_offering
  from public.admission_program_offerings
  where id = v_conf.admission_program_offering_id
    and institution_id = v_inst;

  select * into v_map
  from public.admission_offering_academic_mappings
  where admission_program_offering_id = v_conf.admission_program_offering_id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_BATCH_MAPPING_MISSING';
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

  -- Link applicant → user (stable after completion)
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
      -- soft conflict: prefer existing student email; block only if neither matches applicant
      if lower(btrim(coalesce(v_user.email, ''))) is distinct from lower(btrim(v_applicant.email)) then
        raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
      end if;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  -- One ACTIVE enrolment per student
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
  else
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id,
      semester_id, section_id, status, effective_from,
      created_by, updated_by
    ) values (
      v_inst, v_student.id, v_map.programme_id, v_map.batch_id,
      v_map.semester_id, v_map.section_id, 'ACTIVE', current_date,
      auth.uid(), auth.uid()
    )
    returning * into v_enrol;
    v_enrol_created := true;
  end if;

  if not v_handover_exists then
    insert into public.admission_student_handovers (
      institution_id, admission_confirmation_id, application_id, applicant_id,
      user_id, student_profile_id, admission_program_offering_id, programme_id,
      academic_batch_id, academic_semester_id, academic_section_id,
      academic_enrollment_id, status, started_at, completed_at,
      created_by, updated_by
    ) values (
      v_inst, p_confirmation_id, v_conf.application_id, v_conf.applicant_id,
      p_user_id, v_student.id, v_conf.admission_program_offering_id, v_map.programme_id,
      v_map.batch_id, v_map.semester_id, v_map.section_id,
      v_enrol.id, 'COMPLETED', now(), now(),
      auth.uid(), auth.uid()
    )
    returning * into v_handover;
  else
    update public.admission_student_handovers
    set user_id = p_user_id,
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
      'status', v_handover.status
    )
  );

  return v_handover;
end;
$$;

revoke all on function public.finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;

comment on function public.finalize_admission_student_handover(uuid, uuid, text) is
  'Narrow SECURITY DEFINER handover: create/reuse student_profiles + student_academic_enrolments for a CONFIRMED admission. Not a generic Academics write bypass.';
