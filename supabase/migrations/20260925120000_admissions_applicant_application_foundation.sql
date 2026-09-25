-- ISSM College OS
-- Admissions Phase 3A: Applicant + Application foundation.
-- Additive only. Does not edit historical migrations.
-- Does not alter Academics/Placements tables, student_profiles, or programmes masters.
-- Does not create admissions_students / parallel student identity.
-- Does not implement leads, documents, MET, interviews, offers, fees, or student handover.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_applications_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_applications_reader() from public, anon;
grant execute on function public.is_admissions_applications_reader() to authenticated;

comment on function public.is_admissions_applications_reader() is
  'SECURITY DEFINER. True for any ACTIVE Admissions staff membership or Admissions module admin/GSA.';

create or replace function public.is_admissions_applications_writer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_app_user_is_active()
    and public.current_user_has_module('ADMISSIONS')
    and (
      public.is_admissions_module_admin()
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
          and m.role_code in (
            'ADMISSIONS_ADMIN',
            'ADMISSIONS_MANAGER',
            'COUNSELLOR',
            'APPLICATION_REVIEWER'
          )
      )
    );
$$;

revoke all on function public.is_admissions_applications_writer() from public, anon;
grant execute on function public.is_admissions_applications_writer() to authenticated;

comment on function public.is_admissions_applications_writer() is
  'SECURITY DEFINER. True for Admissions module admin/GSA or ACTIVE writer membership roles.';

-- ---------------------------------------------------------------------------
-- Application number counters (concurrency-safe)
-- Format: ISSM-ADM-{YYYY}-{000001}
-- ---------------------------------------------------------------------------
create table public.admission_application_number_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint admission_application_number_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint admission_application_number_counters_value_check check (last_value >= 0)
);

comment on table public.admission_application_number_counters is
  'Per-institution yearly counters for immutable application numbers. Locked via UPDATE ... RETURNING.';

alter table public.admission_application_number_counters enable row level security;
alter table public.admission_application_number_counters force row level security;

revoke all on table public.admission_application_number_counters from public, anon, authenticated;

create or replace function public.admissions_next_application_number(
  p_institution_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'UTC'))::integer;
  v_next integer;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;

  insert into public.admission_application_number_counters (
    institution_id, year_label, last_value
  ) values (
    p_institution_id, v_year, 0
  )
  on conflict (institution_id, year_label) do nothing;

  update public.admission_application_number_counters
  set last_value = last_value + 1,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_next;

  if v_next is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate application number';
  end if;

  return format('ISSM-ADM-%s-%s', v_year, lpad(v_next::text, 6, '0'));
end;
$$;

revoke all on function public.admissions_next_application_number(uuid)
  from public, anon, authenticated;

comment on function public.admissions_next_application_number(uuid) is
  'SECURITY DEFINER. Allocates the next ISSM-ADM-{YYYY}-{seq} number under row lock. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- admission_applicants
-- ---------------------------------------------------------------------------
create table public.admission_applicants (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  first_name text not null,
  middle_name text,
  last_name text not null,
  email text not null,
  mobile text not null,
  alternate_mobile text,
  date_of_birth date,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_applicants_status_check check (
    status in ('ACTIVE', 'ARCHIVED')
  ),
  constraint admission_applicants_first_name_not_blank check (length(btrim(first_name)) > 0),
  constraint admission_applicants_last_name_not_blank check (length(btrim(last_name)) > 0),
  constraint admission_applicants_email_not_blank check (length(btrim(email)) > 0),
  constraint admission_applicants_mobile_not_blank check (length(btrim(mobile)) > 0)
);

comment on table public.admission_applicants is
  'Admissions CRM person identity. Institution-scoped. Separate from applications and from student_profiles. Soft archive only.';

create unique index admission_applicants_id_institution_uidx
  on public.admission_applicants (id, institution_id);

-- Duplicate rule: one ACTIVE applicant per institution + normalized email + mobile.
-- Archived applicants do not block re-creation. Email or mobile alone is not globally unique.
create unique index admission_applicants_active_email_mobile_uidx
  on public.admission_applicants (
    institution_id,
    lower(btrim(email)),
    btrim(mobile)
  )
  where status = 'ACTIVE';

create index admission_applicants_institution_status_idx
  on public.admission_applicants (institution_id, status);
create index admission_applicants_institution_email_idx
  on public.admission_applicants (institution_id, lower(btrim(email)));
create index admission_applicants_institution_mobile_idx
  on public.admission_applicants (institution_id, btrim(mobile));
create index admission_applicants_institution_name_idx
  on public.admission_applicants (institution_id, lower(btrim(last_name)), lower(btrim(first_name)));

create trigger admission_applicants_set_updated_at
before update on public.admission_applicants
for each row execute function public.set_updated_at();

alter table public.admission_applicants enable row level security;
alter table public.admission_applicants force row level security;

revoke all on table public.admission_applicants from public, anon, authenticated;
grant select, insert, update on table public.admission_applicants to authenticated;

create policy admission_applicants_select_reader
  on public.admission_applicants
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_reader()
  );

create policy admission_applicants_insert_writer
  on public.admission_applicants
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

create policy admission_applicants_update_writer
  on public.admission_applicants
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

-- Composite unique needed for institution-safe offering FK (additive to Phase 2B).
create unique index if not exists admission_program_offerings_id_institution_uidx
  on public.admission_program_offerings (id, institution_id);

-- ---------------------------------------------------------------------------
-- admission_applications
-- ---------------------------------------------------------------------------
create table public.admission_applications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  applicant_id uuid not null references public.admission_applicants (id) on delete restrict,
  admission_program_offering_id uuid not null
    references public.admission_program_offerings (id) on delete restrict,
  application_number text not null,
  status text not null default 'DRAFT',
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_applications_applicant_institution_fkey
    foreign key (applicant_id, institution_id)
    references public.admission_applicants (id, institution_id)
    on delete restrict,
  constraint admission_applications_offering_institution_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete restrict,
  constraint admission_applications_status_check check (
    status in ('DRAFT', 'SUBMITTED', 'CANCELLED')
  ),
  constraint admission_applications_number_not_blank check (length(btrim(application_number)) > 0),
  constraint admission_applications_submitted_at_check check (
    (status = 'DRAFT' and submitted_at is null)
    or (status = 'SUBMITTED' and submitted_at is not null)
    or (status = 'CANCELLED')
  )
);

comment on table public.admission_applications is
  'One application by an applicant for one admission programme offering. Not a student record. Soft cancel only.';

create unique index admission_applications_institution_number_uidx
  on public.admission_applications (institution_id, application_number);
create unique index admission_applications_id_institution_uidx
  on public.admission_applications (id, institution_id);

-- Prevent two active (DRAFT/SUBMITTED) applications for the same applicant + offering.
-- CANCELLED does not block a later re-application.
create unique index admission_applications_active_applicant_offering_uidx
  on public.admission_applications (applicant_id, admission_program_offering_id)
  where status in ('DRAFT', 'SUBMITTED');

create index admission_applications_institution_status_idx
  on public.admission_applications (institution_id, status);
create index admission_applications_applicant_idx
  on public.admission_applications (applicant_id);
create index admission_applications_offering_idx
  on public.admission_applications (admission_program_offering_id);
create index admission_applications_institution_created_idx
  on public.admission_applications (institution_id, created_at desc);

create trigger admission_applications_set_updated_at
before update on public.admission_applications
for each row execute function public.set_updated_at();

create or replace function public.admission_applications_assert_parents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_applicant public.admission_applicants%rowtype;
  v_offering public.admission_program_offerings%rowtype;
  v_intake public.admission_intakes%rowtype;
  v_cycle public.admission_cycles%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.application_number is distinct from old.application_number then
      raise exception 'ADMISSIONS_VALIDATION: application number is immutable';
    end if;
    if new.applicant_id is distinct from old.applicant_id then
      raise exception 'ADMISSIONS_VALIDATION: applicant cannot be changed on an application';
    end if;
    if new.admission_program_offering_id is distinct from old.admission_program_offering_id
       and old.status is distinct from 'DRAFT' then
      raise exception 'ADMISSIONS_VALIDATION: programme offering can only change while the application is DRAFT';
    end if;
    if new.institution_id is distinct from old.institution_id then
      raise exception 'ADMISSIONS_VALIDATION: institution cannot be changed on an application';
    end if;
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = new.applicant_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: applicant was not found in this institution';
  end if;

  if v_applicant.status = 'ARCHIVED' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: archived applicants cannot receive new applications';
  end if;

  select * into v_offering
  from public.admission_program_offerings
  where id = new.admission_program_offering_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: programme offering was not found in this institution';
  end if;

  if tg_op = 'INSERT' or new.admission_program_offering_id is distinct from old.admission_program_offering_id then
    if v_offering.status is distinct from 'OPEN' then
      raise exception 'ADMISSIONS_VALIDATION: applications can only be created against OPEN programme offerings';
    end if;
  end if;

  select * into v_intake
  from public.admission_intakes
  where id = v_offering.admission_intake_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: intake was not found in this institution';
  end if;

  if v_intake.status in ('ARCHIVED', 'CLOSED') and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: applications cannot be created for closed or archived intakes';
  end if;

  select * into v_cycle
  from public.admission_cycles
  where id = v_intake.admission_cycle_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: cycle was not found in this institution';
  end if;

  if v_cycle.status in ('ARCHIVED', 'CLOSED') and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: applications cannot be created for closed or archived cycles';
  end if;

  if new.status = 'SUBMITTED' and new.submitted_at is null then
    raise exception 'ADMISSIONS_VALIDATION: submitted applications require submitted_at';
  end if;

  if new.status = 'DRAFT' and new.submitted_at is not null then
    raise exception 'ADMISSIONS_VALIDATION: draft applications cannot have submitted_at';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_applications_assert_parents() from public, anon, authenticated;

create trigger admission_applications_assert_parents
before insert or update of
  applicant_id,
  admission_program_offering_id,
  institution_id,
  application_number,
  status,
  submitted_at
on public.admission_applications
for each row execute function public.admission_applications_assert_parents();

alter table public.admission_applications enable row level security;
alter table public.admission_applications force row level security;

revoke all on table public.admission_applications from public, anon, authenticated;
grant select, insert, update on table public.admission_applications to authenticated;

create policy admission_applications_select_reader
  on public.admission_applications
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_reader()
  );

create policy admission_applications_insert_writer
  on public.admission_applications
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

create policy admission_applications_update_writer
  on public.admission_applications
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_applications_writer()
  );

-- ---------------------------------------------------------------------------
-- Atomic CRM write + required audit (preferred for critical mutations)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_crm_write_required_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    coalesce(
      (
        select m.role_code
        from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
        limit 1
      ),
      'MODULE_ADMIN'
    ),
    p_action,
    p_entity_type,
    p_entity_id,
    p_before,
    p_after,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.admissions_crm_write_required_audit(text, text, uuid, jsonb, jsonb)
  from public, anon, authenticated;

comment on function public.admissions_crm_write_required_audit(text, text, uuid, jsonb, jsonb) is
  'SECURITY DEFINER. Internal Admissions CRM audit insert. EXECUTE revoked from authenticated.';

create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid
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
begin
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null or p_applicant_id is null or p_admission_program_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  end if;

  v_number := public.admissions_next_application_number(v_inst);

  insert into public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by
  ) values (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_number,
    'DRAFT',
    null,
    auth.uid(),
    auth.uid()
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
      'status', v_row.status
    )
  );

  return v_row;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid) to authenticated;

create or replace function public.submit_admission_application(
  p_application_id uuid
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
begin
  if not public.is_admissions_applications_writer() then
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

  if v_before.status is distinct from 'DRAFT' then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT applications can be submitted';
  end if;

  update public.admission_applications
  set status = 'SUBMITTED',
      submitted_at = now(),
      updated_by = auth.uid()
  where id = p_application_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_SUBMITTED',
    'ADMISSION_APPLICATION',
    v_row.id,
    jsonb_build_object(
      'id', v_before.id,
      'application_number', v_before.application_number,
      'status', v_before.status
    ),
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'status', v_row.status,
      'submitted_at', v_row.submitted_at
    )
  );

  return v_row;
end;
$$;

revoke all on function public.submit_admission_application(uuid) from public, anon;
grant execute on function public.submit_admission_application(uuid) to authenticated;

create or replace function public.cancel_admission_application(
  p_application_id uuid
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
begin
  if not public.is_admissions_applications_writer() then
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

  if v_before.status not in ('DRAFT', 'SUBMITTED') then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT or SUBMITTED applications can be cancelled';
  end if;

  update public.admission_applications
  set status = 'CANCELLED',
      updated_by = auth.uid()
  where id = p_application_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_CANCELLED',
    'ADMISSION_APPLICATION',
    v_row.id,
    jsonb_build_object(
      'id', v_before.id,
      'application_number', v_before.application_number,
      'status', v_before.status
    ),
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.cancel_admission_application(uuid) from public, anon;
grant execute on function public.cancel_admission_application(uuid) to authenticated;
