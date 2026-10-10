-- ISSM College OS
-- Awarding University lifecycle: master → offering mapping → application →
-- offer → confirmation → academic mapping → enrolment.
-- Forward-only. Does not backfill university on existing records.
-- Preserves institution isolation, RLS / FORCE RLS, RPC-first lifecycle.

-- ---------------------------------------------------------------------------
-- 1. Master: admission_awarding_universities
-- ---------------------------------------------------------------------------
create table public.admission_awarding_universities (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  country text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_awarding_universities_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint admission_awarding_universities_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_awarding_universities_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_awarding_universities_id_inst_key unique (id, institution_id)
);

comment on table public.admission_awarding_universities is
  'Institution-scoped awarding / affiliating universities selectable during Admissions.';

create unique index admission_awarding_universities_inst_code_uidx
  on public.admission_awarding_universities (institution_id, lower(btrim(code)));
create index admission_awarding_universities_inst_status_idx
  on public.admission_awarding_universities (institution_id, status);

create trigger admission_awarding_universities_set_updated_at
before update on public.admission_awarding_universities
for each row execute function public.set_updated_at();

alter table public.admission_awarding_universities enable row level security;
alter table public.admission_awarding_universities force row level security;
revoke all on table public.admission_awarding_universities from public, anon, authenticated;
grant select, insert, update on table public.admission_awarding_universities to authenticated;

create policy admission_awarding_universities_select
  on public.admission_awarding_universities for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_awarding_universities_insert
  on public.admission_awarding_universities for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_awarding_universities_update
  on public.admission_awarding_universities for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

-- ---------------------------------------------------------------------------
-- 2. Offering ↔ university mapping (+ optional seat capacity)
-- ---------------------------------------------------------------------------
create table public.admission_program_offering_universities (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  awarding_university_id uuid not null
    references public.admission_awarding_universities (id) on delete restrict,
  status text not null default 'ACTIVE',
  seat_capacity integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_program_offering_universities_offering_inst_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_program_offering_universities_university_inst_fkey
    foreign key (awarding_university_id, institution_id)
    references public.admission_awarding_universities (id, institution_id)
    on delete restrict,
  constraint admission_program_offering_universities_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint admission_program_offering_universities_capacity_check check (
    seat_capacity is null or seat_capacity > 0
  ),
  constraint admission_program_offering_universities_id_inst_key unique (id, institution_id),
  constraint admission_program_offering_universities_offering_univ_key
    unique (admission_program_offering_id, awarding_university_id)
);

comment on table public.admission_program_offering_universities is
  'Allowed awarding universities for a programme offering, with optional university seat quota.';

create index admission_program_offering_universities_offering_idx
  on public.admission_program_offering_universities (admission_program_offering_id, status);
create index admission_program_offering_universities_inst_idx
  on public.admission_program_offering_universities (institution_id, status);

create trigger admission_program_offering_universities_set_updated_at
before update on public.admission_program_offering_universities
for each row execute function public.set_updated_at();

alter table public.admission_program_offering_universities enable row level security;
alter table public.admission_program_offering_universities force row level security;
revoke all on table public.admission_program_offering_universities from public, anon, authenticated;
grant select, insert, update on table public.admission_program_offering_universities to authenticated;

create policy admission_program_offering_universities_select
  on public.admission_program_offering_universities for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

create policy admission_program_offering_universities_insert
  on public.admission_program_offering_universities for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_program_offering_universities_update
  on public.admission_program_offering_universities for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

-- ---------------------------------------------------------------------------
-- 3. Application / offer / confirmation / enrolment columns
-- ---------------------------------------------------------------------------
alter table public.admission_applications
  add column if not exists awarding_university_id uuid;

alter table public.admission_applications
  drop constraint if exists admission_applications_awarding_university_inst_fkey;

alter table public.admission_applications
  add constraint admission_applications_awarding_university_inst_fkey
    foreign key (awarding_university_id, institution_id)
    references public.admission_awarding_universities (id, institution_id)
    on delete restrict;

create index if not exists admission_applications_awarding_university_idx
  on public.admission_applications (institution_id, awarding_university_id)
  where awarding_university_id is not null;

alter table public.admission_offers
  add column if not exists awarding_university_id uuid,
  add column if not exists snapshot_awarding_university_name text,
  add column if not exists snapshot_awarding_university_code text;

alter table public.admission_offers
  drop constraint if exists admission_offers_awarding_university_inst_fkey;

alter table public.admission_offers
  add constraint admission_offers_awarding_university_inst_fkey
    foreign key (awarding_university_id, institution_id)
    references public.admission_awarding_universities (id, institution_id)
    on delete restrict;

create index if not exists admission_offers_awarding_university_idx
  on public.admission_offers (institution_id, awarding_university_id)
  where awarding_university_id is not null;

alter table public.admission_confirmations
  add column if not exists awarding_university_id uuid,
  add column if not exists snapshot_awarding_university_name text,
  add column if not exists snapshot_awarding_university_code text;

alter table public.admission_confirmations
  drop constraint if exists admission_confirmations_awarding_university_inst_fkey;

alter table public.admission_confirmations
  add constraint admission_confirmations_awarding_university_inst_fkey
    foreign key (awarding_university_id, institution_id)
    references public.admission_awarding_universities (id, institution_id)
    on delete restrict;

create index if not exists admission_confirmations_awarding_university_idx
  on public.admission_confirmations (institution_id, awarding_university_id, status)
  where awarding_university_id is not null;

alter table public.student_academic_enrolments
  add column if not exists awarding_university_id uuid;

alter table public.student_academic_enrolments
  drop constraint if exists student_academic_enrolments_awarding_university_fkey;

-- Enrolments may reference Admissions master across modules; institution-scoped FK.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'student_academic_enrolments_awarding_university_inst_fkey'
  ) then
    alter table public.student_academic_enrolments
      add constraint student_academic_enrolments_awarding_university_inst_fkey
        foreign key (awarding_university_id, institution_id)
        references public.admission_awarding_universities (id, institution_id)
        on delete restrict;
  end if;
end $$;

create index if not exists student_academic_enrolments_awarding_university_idx
  on public.student_academic_enrolments (institution_id, awarding_university_id)
  where awarding_university_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Academic mapping: offering + university → academics
-- ---------------------------------------------------------------------------
alter table public.admission_offering_academic_mappings
  add column if not exists awarding_university_id uuid;

alter table public.admission_offering_academic_mappings
  drop constraint if exists admission_offering_academic_mappings_university_inst_fkey;

alter table public.admission_offering_academic_mappings
  add constraint admission_offering_academic_mappings_university_inst_fkey
    foreign key (awarding_university_id, institution_id)
    references public.admission_awarding_universities (id, institution_id)
    on delete restrict;

drop index if exists admission_offering_academic_mappings_active_offering_uidx;

-- One ACTIVE mapping per offering+university (university-aware).
create unique index admission_offering_academic_mappings_active_offering_univ_uidx
  on public.admission_offering_academic_mappings (admission_program_offering_id, awarding_university_id)
  where status = 'ACTIVE' and awarding_university_id is not null;

-- Preserve at most one ACTIVE legacy unscoped mapping per offering.
create unique index admission_offering_academic_mappings_active_offering_legacy_uidx
  on public.admission_offering_academic_mappings (admission_program_offering_id)
  where status = 'ACTIVE' and awarding_university_id is null;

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
      from public.admission_program_offering_universities m
      where m.admission_program_offering_id = new.admission_program_offering_id
        and m.awarding_university_id = new.awarding_university_id
        and m.institution_id = new.institution_id
        and m.status = 'ACTIVE'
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

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Helper: validate university for offering
-- ---------------------------------------------------------------------------
create or replace function public.admission_awarding_university_allowed_for_offering(
  p_institution_id uuid,
  p_offering_id uuid,
  p_university_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admission_program_offering_universities m
    join public.admission_awarding_universities u
      on u.id = m.awarding_university_id
     and u.institution_id = m.institution_id
    where m.institution_id = p_institution_id
      and m.admission_program_offering_id = p_offering_id
      and m.awarding_university_id = p_university_id
      and m.status = 'ACTIVE'
      and u.status = 'ACTIVE'
  );
$$;

revoke all on function public.admission_awarding_university_allowed_for_offering(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.admission_awarding_university_allowed_for_offering(uuid, uuid, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Set / change application awarding university
-- ---------------------------------------------------------------------------
create or replace function public.set_admission_application_awarding_university(
  p_application_id uuid,
  p_awarding_university_id uuid,
  p_reason text default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_applications%rowtype;
  v_row public.admission_applications%rowtype;
  v_univ public.admission_awarding_universities%rowtype;
begin
  -- Setup managers (ADMIN/MANAGER/module admin). Counsellors cannot change university.
  if not public.is_admissions_setup_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;
  if v_before.status = 'CANCELLED' then
    raise exception 'ADMISSIONS_VALIDATION: cancelled applications cannot change awarding university';
  end if;

  if exists (
    select 1 from public.admission_confirmations c
    where c.application_id = p_application_id
      and c.institution_id = v_inst
      and c.status = 'CONFIRMED'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is locked after admission confirmation';
  end if;

  if exists (
    select 1 from public.admission_offers o
    where o.application_id = p_application_id
      and o.institution_id = v_inst
      and o.status in ('ISSUED', 'ACCEPTED')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: withdraw the issued/accepted offer before changing awarding university, then issue a new offer';
  end if;

  if p_awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;

  select * into v_univ
  from public.admission_awarding_universities
  where id = p_awarding_university_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: awarding university was not found';
  end if;
  if v_univ.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is inactive';
  end if;
  if not public.admission_awarding_university_allowed_for_offering(
    v_inst, v_before.admission_program_offering_id, p_awarding_university_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  if v_before.awarding_university_id is not distinct from p_awarding_university_id then
    return v_before;
  end if;

  update public.admission_applications
  set awarding_university_id = p_awarding_university_id,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_application_id
    and institution_id = v_inst
  returning * into v_row;

  -- Keep DRAFT offers aligned with application university (pre-issue only).
  update public.admission_offers
  set awarding_university_id = p_awarding_university_id,
      updated_by = auth.uid(),
      updated_at = now()
  where application_id = p_application_id
    and institution_id = v_inst
    and status = 'DRAFT';

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_AWARDING_UNIVERSITY_CHANGED',
    'ADMISSION_APPLICATION',
    v_row.id,
    jsonb_build_object(
      'awarding_university_id', v_before.awarding_university_id
    ),
    jsonb_build_object(
      'awarding_university_id', v_row.awarding_university_id,
      'awarding_university_code', v_univ.code,
      'awarding_university_name', v_univ.name,
      'reason', nullif(btrim(coalesce(p_reason, '')), '')
    )
  );

  return v_row;
end;
$$;

revoke all on function public.set_admission_application_awarding_university(uuid, uuid, text)
  from public, anon;
grant execute on function public.set_admission_application_awarding_university(uuid, uuid, text)
  to authenticated;
