-- Institution-scoped Placement drive codes.
-- Additive. Does not rewrite existing drive_code values.
-- The counter row is locked by INSERT ... ON CONFLICT. The institutions row is not locked.
-- Generated codes are DRV-0001, DRV-0002, and continue past 9999 as DRV-10000.
-- Existing free-form codes (003, ACME-D1, DEMO_OPEN_2026) are ignored and never rewritten.
-- A generated candidate that already exists advances to the next free DRV code.

create table public.placement_drive_code_counters (
  institution_id uuid primary key references public.institutions (id) on delete restrict,
  last_allocated integer not null,
  constraint placement_drive_code_counters_nonnegative check (last_allocated >= 0)
);

comment on table public.placement_drive_code_counters is
  'Atomic per-institution allocator for generated placement drive codes. Not a drive record.';

revoke all on table public.placement_drive_code_counters from public, anon, authenticated;

alter table public.placement_drive_code_counters enable row level security;
alter table public.placement_drive_code_counters force row level security;

create or replace function public.allocate_placement_drive_code(p_institution_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  allocated integer;
  candidate text;
begin
  if p_institution_id is null then
    raise exception 'PLACEMENT_DRIVE_CODE_INSTITUTION_REQUIRED';
  end if;

  insert into public.placement_drive_code_counters (institution_id, last_allocated)
  select p_institution_id,
         coalesce((
           select max((substring(lower(btrim(d.drive_code)) from '^drv-([0-9]+)$'))::integer)
           from public.placement_drives d
           where d.institution_id = p_institution_id
             and lower(btrim(d.drive_code)) ~ '^drv-[0-9]+$'
         ), 0)
  on conflict (institution_id) do update
    set last_allocated = public.placement_drive_code_counters.last_allocated
  returning last_allocated into allocated;

  loop
    allocated := allocated + 1;
    candidate := 'DRV-' || lpad(allocated::text, 4, '0');
    exit when not exists (
      select 1
      from public.placement_drives d
      where d.institution_id = p_institution_id
        and lower(btrim(d.drive_code)) = lower(candidate)
    );
  end loop;

  update public.placement_drive_code_counters
  set last_allocated = allocated
  where institution_id = p_institution_id;

  return candidate;
end;
$$;

comment on function public.allocate_placement_drive_code(uuid) is
  'Allocates the next DRV-NNNN code for one institution. Sequence is DRV-0001 then DRV-0002. Existing non-DRV codes are ignored and never rewritten. A generated code that already exists is skipped.';

revoke all on function public.allocate_placement_drive_code(uuid) from public, anon, authenticated;

create or replace function public.placement_drives_assign_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.drive_code is not null and length(btrim(NEW.drive_code)) > 0 then
    return NEW;
  end if;
  NEW.drive_code := public.allocate_placement_drive_code(NEW.institution_id);
  return NEW;
end;
$$;

revoke all on function public.placement_drives_assign_code() from public, anon, authenticated;

drop trigger if exists placement_drives_assign_code on public.placement_drives;

create trigger placement_drives_assign_code
before insert on public.placement_drives
for each row
execute function public.placement_drives_assign_code();

-- Prove two allocations are distinct, then remove the test counter so the first real drive is not skipped.
do $$
declare
  inst uuid;
  first_code text;
  second_code text;
begin
  select id into inst from public.institutions limit 1;
  if inst is null then
    raise exception 'PLACEMENT_DRIVE_CODE_SELF_TEST_NO_INSTITUTION';
  end if;

  first_code := public.allocate_placement_drive_code(inst);
  second_code := public.allocate_placement_drive_code(inst);
  if first_code !~ '^DRV-[0-9]{4,}$'
     or second_code !~ '^DRV-[0-9]{4,}$'
     or first_code = second_code then
    raise exception 'PLACEMENT_DRIVE_CODE_SELF_TEST_FAILED: % %', first_code, second_code;
  end if;

  delete from public.placement_drive_code_counters where institution_id = inst;
end;
$$;
