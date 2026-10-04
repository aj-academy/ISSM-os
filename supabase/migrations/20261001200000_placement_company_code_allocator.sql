-- Institution-scoped Placement company codes.
-- Additive. Does not rewrite existing company_code values.
-- The counter row is locked by INSERT ... ON CONFLICT. The institutions row is not locked.

create table public.placement_company_code_counters (
  institution_id uuid primary key references public.institutions (id) on delete restrict,
  last_allocated integer not null,
  constraint placement_company_code_counters_positive check (last_allocated >= 1)
);

comment on table public.placement_company_code_counters is
  'Atomic per-institution allocator for generated placement company codes. Not a company record.';

revoke all on table public.placement_company_code_counters from public, anon, authenticated;

alter table public.placement_company_code_counters enable row level security;
alter table public.placement_company_code_counters force row level security;

create or replace function public.allocate_placement_company_code(p_institution_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  allocated integer;
begin
  if p_institution_id is null then
    raise exception 'PLACEMENT_COMPANY_CODE_INSTITUTION_REQUIRED';
  end if;

  insert into public.placement_company_code_counters (institution_id, last_allocated)
  select p_institution_id,
         coalesce((
           select max((substring(c.company_code from '^COMP-([0-9]{1,6})$'))::integer)
           from public.placement_companies c
           where c.institution_id = p_institution_id
             and c.company_code ~ '^COMP-[0-9]{1,6}$'
         ), 0) + 1
  on conflict (institution_id) do update
    set last_allocated = public.placement_company_code_counters.last_allocated + 1
  returning last_allocated into allocated;

  return 'COMP-' || lpad(allocated::text, 4, '0');
end;
$$;

comment on function public.allocate_placement_company_code(uuid) is
  'Allocates the next COMP-NNNN code for one institution. Existing non-COMP codes are ignored and never rewritten.';

revoke all on function public.allocate_placement_company_code(uuid) from public, anon, authenticated;

create or replace function public.placement_companies_assign_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.company_code is not null and length(btrim(NEW.company_code)) > 0 then
    return NEW;
  end if;
  NEW.company_code := public.allocate_placement_company_code(NEW.institution_id);
  return NEW;
end;
$$;

revoke all on function public.placement_companies_assign_code() from public, anon, authenticated;

drop trigger if exists placement_companies_assign_code on public.placement_companies;

create trigger placement_companies_assign_code
before insert on public.placement_companies
for each row
execute function public.placement_companies_assign_code();

-- Prove two allocations are distinct, then remove the test counter so the first real company can be COMP-0001.
do $$
declare
  inst uuid;
  first_code text;
  second_code text;
begin
  select id into inst from public.institutions limit 1;
  if inst is null then
    raise exception 'PLACEMENT_COMPANY_CODE_SELF_TEST_NO_INSTITUTION';
  end if;
  if exists (
    select 1
    from public.placement_companies
    where institution_id = inst
      and company_code ~ '^COMP-[0-9]{1,6}$'
  ) then
    raise exception 'PLACEMENT_COMPANY_CODE_SELF_TEST_EXISTING_COMP_CODE';
  end if;

  first_code := public.allocate_placement_company_code(inst);
  second_code := public.allocate_placement_company_code(inst);
  if first_code is distinct from 'COMP-0001' or second_code is distinct from 'COMP-0002' then
    raise exception 'PLACEMENT_COMPANY_CODE_SELF_TEST_FAILED: % %', first_code, second_code;
  end if;

  delete from public.placement_company_code_counters where institution_id = inst;
end;
$$;
