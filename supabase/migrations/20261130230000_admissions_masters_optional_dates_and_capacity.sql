-- ISSM College OS
-- Admissions: Optional cycle dates, intake dates, application window timestamps, and seat capacity.
-- Allows initial batch setup (e.g. MBA 2027–2029) without requiring premature date/capacity commitments.
-- Preserves strict ordering validation when both bounds are present.
-- Forward-only and additive. Leaves historical UAT/DEV records untouched.

-- ---------------------------------------------------------------------------
-- 1. admission_cycles: make starts_on and ends_on nullable
-- ---------------------------------------------------------------------------
alter table public.admission_cycles
  alter column starts_on drop not null,
  alter column ends_on drop not null;

alter table public.admission_cycles
  drop constraint if exists admission_cycles_date_range_check;

alter table public.admission_cycles
  add constraint admission_cycles_date_range_check
  check (starts_on is null or ends_on is null or starts_on <= ends_on);

-- ---------------------------------------------------------------------------
-- 2. admission_intakes: make starts_on and ends_on nullable
-- ---------------------------------------------------------------------------
alter table public.admission_intakes
  alter column starts_on drop not null,
  alter column ends_on drop not null;

alter table public.admission_intakes
  drop constraint if exists admission_intakes_date_range_check;

alter table public.admission_intakes
  add constraint admission_intakes_date_range_check
  check (starts_on is null or ends_on is null or starts_on <= ends_on);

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

  if (new.starts_on is not null and v_cycle.starts_on is not null and new.starts_on < v_cycle.starts_on)
     or (new.ends_on is not null and v_cycle.ends_on is not null and new.ends_on > v_cycle.ends_on) then
    raise exception 'ADMISSIONS_VALIDATION: intake dates must fall within the parent cycle';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. admission_program_offerings: make dates and capacity nullable
-- ---------------------------------------------------------------------------
alter table public.admission_program_offerings
  alter column application_opens_at drop not null,
  alter column application_closes_at drop not null,
  alter column seat_capacity drop not null,
  alter column waitlist_capacity drop not null;

alter table public.admission_program_offerings
  drop constraint if exists admission_program_offerings_window_check;

alter table public.admission_program_offerings
  add constraint admission_program_offerings_window_check
  check (application_opens_at is null or application_closes_at is null or application_opens_at < application_closes_at);

alter table public.admission_program_offerings
  drop constraint if exists admission_program_offerings_seat_capacity_check;

alter table public.admission_program_offerings
  add constraint admission_program_offerings_seat_capacity_check
  check (seat_capacity is null or seat_capacity > 0);

alter table public.admission_program_offerings
  drop constraint if exists admission_program_offerings_waitlist_capacity_check;

alter table public.admission_program_offerings
  add constraint admission_program_offerings_waitlist_capacity_check
  check (waitlist_capacity is null or waitlist_capacity >= 0);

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

  if (new.application_opens_at is not null and v_cycle.starts_on is not null and (new.application_opens_at at time zone 'UTC')::date < v_cycle.starts_on)
     or (new.application_closes_at is not null and v_cycle.ends_on is not null and (new.application_closes_at at time zone 'UTC')::date > v_cycle.ends_on) then
    raise exception 'ADMISSIONS_VALIDATION: application window must fall within the parent cycle dates';
  end if;

  return new;
end;
$$;
