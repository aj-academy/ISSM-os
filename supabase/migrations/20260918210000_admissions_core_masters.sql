-- ISSM College OS
-- Admissions Phase 2B: core Admissions masters (cycles, intakes, programme offerings).
-- Additive only. Does not edit historical migrations.
-- Does not alter public.roles, public.users, student_profiles, or Academics/Placements business logic.
-- Reuses canonical public.programmes via FK. Does not duplicate programme masters.
-- Does not create payment, GD, lead, applicant, document, MET, interview, or offer objects.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_setup_manager()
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
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
      )
    );
$$;

revoke all on function public.is_admissions_setup_manager() from public, anon;
grant execute on function public.is_admissions_setup_manager() to authenticated;

comment on function public.is_admissions_setup_manager() is
  'SECURITY DEFINER. True for Admissions module admin/GSA or ACTIVE ADMISSIONS_ADMIN/ADMISSIONS_MANAGER membership.';

create or replace function public.is_admissions_active_staff()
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
      )
    );
$$;

revoke all on function public.is_admissions_active_staff() from public, anon;
grant execute on function public.is_admissions_active_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- admission_cycles
-- ---------------------------------------------------------------------------
create table public.admission_cycles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  academic_year_label text not null,
  starts_on date not null,
  ends_on date not null,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_cycles_status_check check (
    status in ('DRAFT', 'ACTIVE', 'CLOSED', 'ARCHIVED')
  ),
  constraint admission_cycles_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_cycles_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_cycles_year_not_blank check (length(btrim(academic_year_label)) > 0),
  constraint admission_cycles_date_range_check check (starts_on <= ends_on)
);

comment on table public.admission_cycles is
  'Admissions-owned cycle / admission year. Institution-scoped. Soft archive only.';

create unique index admission_cycles_institution_code_uidx
  on public.admission_cycles (institution_id, lower(btrim(code)));
create unique index admission_cycles_id_institution_uidx
  on public.admission_cycles (id, institution_id);
create index admission_cycles_institution_status_idx
  on public.admission_cycles (institution_id, status);
create index admission_cycles_institution_dates_idx
  on public.admission_cycles (institution_id, starts_on, ends_on);

create trigger admission_cycles_set_updated_at
before update on public.admission_cycles
for each row execute function public.set_updated_at();

alter table public.admission_cycles enable row level security;
alter table public.admission_cycles force row level security;

revoke all on table public.admission_cycles from public, anon, authenticated;
grant select, insert, update on table public.admission_cycles to authenticated;

create policy admission_cycles_select_manager
  on public.admission_cycles
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_cycles_select_staff_usable
  on public.admission_cycles
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and not public.is_admissions_setup_manager()
    and status in ('ACTIVE', 'CLOSED')
  );

create policy admission_cycles_insert_manager
  on public.admission_cycles
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_cycles_update_manager
  on public.admission_cycles
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_intakes
-- ---------------------------------------------------------------------------
create table public.admission_intakes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_cycle_id uuid not null references public.admission_cycles (id) on delete restrict,
  code text not null,
  name text not null,
  starts_on date not null,
  ends_on date not null,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_intakes_cycle_institution_fkey
    foreign key (admission_cycle_id, institution_id)
    references public.admission_cycles (id, institution_id)
    on delete restrict,
  constraint admission_intakes_status_check check (
    status in ('DRAFT', 'ACTIVE', 'CLOSED', 'ARCHIVED')
  ),
  constraint admission_intakes_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_intakes_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_intakes_date_range_check check (starts_on <= ends_on)
);

comment on table public.admission_intakes is
  'Admissions-owned intake within a cycle. Soft archive only. Dates must fit parent cycle.';

create unique index admission_intakes_cycle_code_uidx
  on public.admission_intakes (admission_cycle_id, lower(btrim(code)));
create unique index admission_intakes_id_institution_uidx
  on public.admission_intakes (id, institution_id);
create index admission_intakes_institution_status_idx
  on public.admission_intakes (institution_id, status);
create index admission_intakes_cycle_idx
  on public.admission_intakes (admission_cycle_id);

create trigger admission_intakes_set_updated_at
before update on public.admission_intakes
for each row execute function public.set_updated_at();

create or replace function public.admission_intakes_assert_cycle_bounds()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cycle public.admission_cycles%rowtype;
begin
  select * into v_cycle
  from public.admission_cycles
  where id = new.admission_cycle_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: intake cycle was not found in this institution';
  end if;

  if v_cycle.status = 'ARCHIVED' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: archived cycles cannot receive new intakes';
  end if;

  if new.starts_on < v_cycle.starts_on or new.ends_on > v_cycle.ends_on then
    raise exception 'ADMISSIONS_VALIDATION: intake dates must fall within the parent cycle';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_intakes_assert_cycle_bounds() from public, anon, authenticated;

create trigger admission_intakes_assert_cycle_bounds
before insert or update of admission_cycle_id, institution_id, starts_on, ends_on
on public.admission_intakes
for each row execute function public.admission_intakes_assert_cycle_bounds();

alter table public.admission_intakes enable row level security;
alter table public.admission_intakes force row level security;

revoke all on table public.admission_intakes from public, anon, authenticated;
grant select, insert, update on table public.admission_intakes to authenticated;

create policy admission_intakes_select_manager
  on public.admission_intakes
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_intakes_select_staff_usable
  on public.admission_intakes
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and not public.is_admissions_setup_manager()
    and status in ('ACTIVE', 'CLOSED')
  );

create policy admission_intakes_insert_manager
  on public.admission_intakes
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_intakes_update_manager
  on public.admission_intakes
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

-- ---------------------------------------------------------------------------
-- admission_program_offerings
-- ---------------------------------------------------------------------------
create table public.admission_program_offerings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  admission_intake_id uuid not null references public.admission_intakes (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  application_opens_at timestamptz not null,
  application_closes_at timestamptz not null,
  seat_capacity integer not null,
  waitlist_capacity integer not null default 0,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_program_offerings_intake_institution_fkey
    foreign key (admission_intake_id, institution_id)
    references public.admission_intakes (id, institution_id)
    on delete restrict,
  constraint admission_program_offerings_status_check check (
    status in ('DRAFT', 'OPEN', 'PAUSED', 'CLOSED', 'ARCHIVED')
  ),
  constraint admission_program_offerings_window_check check (
    application_opens_at < application_closes_at
  ),
  constraint admission_program_offerings_seat_capacity_check check (seat_capacity > 0),
  constraint admission_program_offerings_waitlist_capacity_check check (waitlist_capacity >= 0)
);

comment on table public.admission_program_offerings is
  'Maps canonical programmes to an Admissions intake with application window and planned capacity. Soft archive only.';

create unique index admission_program_offerings_intake_programme_uidx
  on public.admission_program_offerings (admission_intake_id, programme_id);
create index admission_program_offerings_institution_status_idx
  on public.admission_program_offerings (institution_id, status);
create index admission_program_offerings_intake_idx
  on public.admission_program_offerings (admission_intake_id);
create index admission_program_offerings_programme_idx
  on public.admission_program_offerings (programme_id);

create trigger admission_program_offerings_set_updated_at
before update on public.admission_program_offerings
for each row execute function public.set_updated_at();

create or replace function public.admission_program_offerings_assert_parents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_intake public.admission_intakes%rowtype;
  v_cycle public.admission_cycles%rowtype;
  v_programme public.programmes%rowtype;
begin
  select * into v_intake
  from public.admission_intakes
  where id = new.admission_intake_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: intake was not found in this institution';
  end if;

  if v_intake.status = 'ARCHIVED' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: archived intakes cannot receive new programme offerings';
  end if;

  select * into v_cycle
  from public.admission_cycles
  where id = v_intake.admission_cycle_id
    and institution_id = new.institution_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: parent cycle was not found in this institution';
  end if;

  if v_cycle.status = 'ARCHIVED' and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: archived cycles cannot receive new programme offerings';
  end if;

  select * into v_programme
  from public.programmes
  where id = new.programme_id;

  if not found then
    raise exception 'ADMISSIONS_VALIDATION: programme was not found';
  end if;

  if v_programme.institution_id is distinct from new.institution_id then
    raise exception 'ADMISSIONS_VALIDATION: programme must belong to the same institution';
  end if;

  if new.status = 'OPEN' then
    if v_intake.status is distinct from 'ACTIVE' then
      raise exception 'ADMISSIONS_VALIDATION: programme offerings can only open when the intake is ACTIVE';
    end if;
    if v_cycle.status is distinct from 'ACTIVE' then
      raise exception 'ADMISSIONS_VALIDATION: programme offerings can only open when the cycle is ACTIVE';
    end if;
    if v_programme.status is distinct from 'ACTIVE' then
      raise exception 'ADMISSIONS_VALIDATION: programme offerings can only open for ACTIVE programmes';
    end if;
  end if;

  if (new.application_opens_at at time zone 'UTC')::date < v_cycle.starts_on
     or (new.application_closes_at at time zone 'UTC')::date > v_cycle.ends_on then
    raise exception 'ADMISSIONS_VALIDATION: application window must fall within the parent cycle dates';
  end if;

  return new;
end;
$$;

revoke all on function public.admission_program_offerings_assert_parents() from public, anon, authenticated;

create trigger admission_program_offerings_assert_parents
before insert or update of admission_intake_id, institution_id, programme_id, application_opens_at, application_closes_at, status
on public.admission_program_offerings
for each row execute function public.admission_program_offerings_assert_parents();

alter table public.admission_program_offerings enable row level security;
alter table public.admission_program_offerings force row level security;

revoke all on table public.admission_program_offerings from public, anon, authenticated;
grant select, insert, update on table public.admission_program_offerings to authenticated;

create policy admission_program_offerings_select_manager
  on public.admission_program_offerings
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_program_offerings_select_staff_usable
  on public.admission_program_offerings
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
    and not public.is_admissions_setup_manager()
    and status in ('OPEN', 'PAUSED', 'CLOSED')
  );

create policy admission_program_offerings_insert_manager
  on public.admission_program_offerings
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );

create policy admission_program_offerings_update_manager
  on public.admission_program_offerings
  for update
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_setup_manager()
  );
