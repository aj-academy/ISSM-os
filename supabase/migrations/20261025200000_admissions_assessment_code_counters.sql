-- Additive assessment-code allocator.
-- One counter per institution and delivery mode. The row lock on UPDATE
-- serializes concurrent creators. The counter only increases, so a deleted
-- or archived assessment never frees its code. Existing rows are not rewritten.
-- The institution prefix comes from institutions.short_name.

create table public.admission_assessment_code_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  delivery_mode text not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, delivery_mode),
  constraint admission_assessment_code_counters_mode_check
    check (delivery_mode in ('NATIVE', 'HTML')),
  constraint admission_assessment_code_counters_value_check
    check (last_value >= 0)
);

comment on table public.admission_assessment_code_counters is
  'Per-institution counters for assessment codes. Locked via UPDATE ... RETURNING. Values are never reused.';

alter table public.admission_assessment_code_counters enable row level security;
alter table public.admission_assessment_code_counters force row level security;

revoke all on table public.admission_assessment_code_counters from public, anon, authenticated;

create or replace function public.admissions_allocate_assessment_code(
  p_institution_id uuid,
  p_delivery_mode text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_kind text;
  v_prefix text;
  v_next integer;
  v_code text;
  v_guard integer := 0;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;

  if p_delivery_mode = 'HTML' then
    v_mode := 'HTML';
    v_kind := 'HTML';
  elsif p_delivery_mode is null or p_delivery_mode = 'NATIVE' then
    v_mode := 'NATIVE';
    v_kind := 'NAT';
  else
    raise exception 'ADMISSIONS_VALIDATION: delivery mode must be NATIVE or HTML';
  end if;

  select left(upper(regexp_replace(short_name, '[^A-Za-z0-9]', '', 'g')), 12)
    into v_prefix
  from public.institutions
  where id = p_institution_id;

  if v_prefix is null then
    raise exception 'ADMISSIONS_VALIDATION: institution was not found';
  end if;
  if v_prefix = '' then
    v_prefix := 'INST';
  end if;

  insert into public.admission_assessment_code_counters (
    institution_id, delivery_mode, last_value
  ) values (
    p_institution_id, v_mode, 0
  )
  on conflict (institution_id, delivery_mode) do nothing;

  loop
    v_guard := v_guard + 1;
    if v_guard > 1000 then
      raise exception 'ADMISSIONS_VALIDATION: unable to allocate assessment code';
    end if;

    update public.admission_assessment_code_counters
    set last_value = last_value + 1,
        updated_at = now()
    where institution_id = p_institution_id
      and delivery_mode = v_mode
    returning last_value into v_next;

    if v_next is null then
      raise exception 'ADMISSIONS_VALIDATION: unable to allocate assessment code';
    end if;

    v_code := v_prefix || '-' || v_kind || '-' || lpad(v_next::text, 4, '0');

    exit when not exists (
      select 1
      from public.admission_met_tests
      where institution_id = p_institution_id
        and lower(btrim(code)) = lower(v_code)
    );
  end loop;

  return v_code;
end;
$$;

revoke all on function public.admissions_allocate_assessment_code(uuid, text)
  from public, anon, authenticated;

grant execute on function public.admissions_allocate_assessment_code(uuid, text) to service_role;

create or replace function public.admissions_assessment_codes_ready()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select to_regclass('public.admission_assessment_code_counters') is not null
    and to_regprocedure('public.admissions_allocate_assessment_code(uuid, text)') is not null;
$$;

revoke all on function public.admissions_assessment_codes_ready()
  from public, anon, authenticated;

grant execute on function public.admissions_assessment_codes_ready() to service_role;

comment on function public.admissions_allocate_assessment_code(uuid, text) is
  'SECURITY DEFINER. Allocates {institution}-{NAT|HTML}-{seq} under a row lock. Execute is limited to service_role.';
