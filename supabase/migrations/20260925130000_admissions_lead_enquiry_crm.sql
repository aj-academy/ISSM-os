-- ISSM College OS
-- Admissions Phase 3B: Lead / Enquiry CRM.
-- Additive only. Stacked on Phase 3A applicant/application foundation.
-- Does not alter Academics/Placements, student_profiles, or programmes masters.
-- Does not create admissions_students / parallel student identity.
-- Does not implement documents, MET, interviews, offers, fees, or student handover.

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_leads_reader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_active_staff();
$$;

revoke all on function public.is_admissions_leads_reader() from public, anon;
grant execute on function public.is_admissions_leads_reader() to authenticated;

create or replace function public.is_admissions_leads_writer()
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
            'COUNSELLOR'
          )
      )
    );
$$;

revoke all on function public.is_admissions_leads_writer() from public, anon;
grant execute on function public.is_admissions_leads_writer() to authenticated;

-- ---------------------------------------------------------------------------
-- Lead number counters — ISSM-LEAD-{YYYY}-{000001}
-- ---------------------------------------------------------------------------
create table public.admission_lead_number_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint admission_lead_number_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint admission_lead_number_counters_value_check check (last_value >= 0)
);

alter table public.admission_lead_number_counters enable row level security;
alter table public.admission_lead_number_counters force row level security;
revoke all on table public.admission_lead_number_counters from public, anon, authenticated;

create or replace function public.admissions_next_lead_number(p_institution_id uuid)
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

  insert into public.admission_lead_number_counters (institution_id, year_label, last_value)
  values (p_institution_id, v_year, 0)
  on conflict (institution_id, year_label) do nothing;

  update public.admission_lead_number_counters
  set last_value = last_value + 1,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_next;

  if v_next is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate lead number';
  end if;

  return format('ISSM-LEAD-%s-%s', v_year, lpad(v_next::text, 6, '0'));
end;
$$;

revoke all on function public.admissions_next_lead_number(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- admission_leads
-- ---------------------------------------------------------------------------
create table public.admission_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_number text not null,
  first_name text not null,
  middle_name text,
  last_name text not null,
  email text,
  mobile text not null,
  alternate_mobile text,
  programme_id uuid references public.programmes (id) on delete restrict,
  admission_program_offering_id uuid
    references public.admission_program_offerings (id) on delete restrict,
  source text not null default 'OTHER',
  status text not null default 'NEW',
  assigned_to_user_id uuid references public.users (id) on delete restrict,
  enquiry_summary text,
  next_follow_up_at timestamptz,
  converted_applicant_id uuid references public.admission_applicants (id) on delete restrict,
  converted_application_id uuid references public.admission_applications (id) on delete restrict,
  converted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_leads_status_check check (
    status in (
      'NEW',
      'CONTACTED',
      'FOLLOW_UP',
      'QUALIFIED',
      'NOT_INTERESTED',
      'CONVERTED',
      'CLOSED'
    )
  ),
  constraint admission_leads_source_check check (
    source in (
      'WEBSITE',
      'WALK_IN',
      'PHONE',
      'WHATSAPP',
      'EMAIL',
      'COLLEGE_EVENT',
      'REFERRAL',
      'SOCIAL_MEDIA',
      'CAMPAIGN',
      'OTHER'
    )
  ),
  constraint admission_leads_first_name_not_blank check (length(btrim(first_name)) > 0),
  constraint admission_leads_last_name_not_blank check (length(btrim(last_name)) > 0),
  constraint admission_leads_mobile_not_blank check (length(btrim(mobile)) > 0),
  constraint admission_leads_number_not_blank check (length(btrim(lead_number)) > 0),
  constraint admission_leads_converted_consistency_check check (
    (
      status = 'CONVERTED'
      and converted_applicant_id is not null
      and converted_application_id is not null
      and converted_at is not null
    )
    or (
      status is distinct from 'CONVERTED'
      and converted_applicant_id is null
      and converted_application_id is null
      and converted_at is null
    )
  )
);

comment on table public.admission_leads is
  'Admissions enquiry/lead CRM identity. Separate from applicants and applications. Soft close only.';

create unique index admission_leads_institution_number_uidx
  on public.admission_leads (institution_id, lead_number);
create unique index admission_leads_id_institution_uidx
  on public.admission_leads (id, institution_id);
create index admission_leads_institution_status_idx
  on public.admission_leads (institution_id, status);
create index admission_leads_institution_source_idx
  on public.admission_leads (institution_id, source);
create index admission_leads_institution_mobile_idx
  on public.admission_leads (institution_id, btrim(mobile));
create index admission_leads_institution_email_idx
  on public.admission_leads (institution_id, lower(btrim(email)))
  where email is not null;
create index admission_leads_assigned_idx
  on public.admission_leads (institution_id, assigned_to_user_id);
create index admission_leads_next_follow_up_idx
  on public.admission_leads (institution_id, next_follow_up_at)
  where next_follow_up_at is not null
    and status not in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED');
create index admission_leads_programme_idx
  on public.admission_leads (programme_id)
  where programme_id is not null;
create index admission_leads_offering_idx
  on public.admission_leads (admission_program_offering_id)
  where admission_program_offering_id is not null;

create trigger admission_leads_set_updated_at
before update on public.admission_leads
for each row execute function public.set_updated_at();

create or replace function public.admission_leads_assert_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_membership public.admissions_staff_memberships%rowtype;
  v_programme public.programmes%rowtype;
  v_offering public.admission_program_offerings%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.lead_number is distinct from old.lead_number then
      raise exception 'ADMISSIONS_VALIDATION: lead number is immutable';
    end if;
    if new.institution_id is distinct from old.institution_id then
      raise exception 'ADMISSIONS_VALIDATION: institution cannot be changed on a lead';
    end if;
    if old.status = 'CONVERTED' and new.status is distinct from 'CONVERTED' then
      raise exception 'ADMISSIONS_VALIDATION: converted leads cannot change status';
    end if;
    if old.status = 'CONVERTED'
       and (
         new.converted_applicant_id is distinct from old.converted_applicant_id
         or new.converted_application_id is distinct from old.converted_application_id
       ) then
      raise exception 'ADMISSIONS_VALIDATION: conversion references are immutable';
    end if;
  end if;

  if new.programme_id is not null then
    select * into v_programme
    from public.programmes
    where id = new.programme_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: programme was not found';
    end if;
    if v_programme.institution_id is distinct from new.institution_id then
      raise exception 'ADMISSIONS_VALIDATION: programme must belong to the same institution';
    end if;
  end if;

  if new.admission_program_offering_id is not null then
    select * into v_offering
    from public.admission_program_offerings
    where id = new.admission_program_offering_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: programme offering was not found in this institution';
    end if;
    if new.programme_id is null then
      new.programme_id := v_offering.programme_id;
    elsif new.programme_id is distinct from v_offering.programme_id then
      raise exception 'ADMISSIONS_VALIDATION: programme interest must match the selected offering';
    end if;
  end if;

  if new.assigned_to_user_id is not null then
    select * into v_membership
    from public.admissions_staff_memberships
    where user_id = new.assigned_to_user_id
      and institution_id = new.institution_id
      and status = 'ACTIVE'
      and role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR');
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: assigned staff must be an active Admissions counsellor/admin in this institution';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.admission_leads_assert_integrity() from public, anon, authenticated;

create trigger admission_leads_assert_integrity
before insert or update of
  lead_number,
  institution_id,
  programme_id,
  admission_program_offering_id,
  assigned_to_user_id,
  status,
  converted_applicant_id,
  converted_application_id
on public.admission_leads
for each row execute function public.admission_leads_assert_integrity();

alter table public.admission_leads enable row level security;
alter table public.admission_leads force row level security;
revoke all on table public.admission_leads from public, anon, authenticated;
grant select, insert, update on table public.admission_leads to authenticated;

create policy admission_leads_select_reader
  on public.admission_leads for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_leads_insert_writer
  on public.admission_leads for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

create policy admission_leads_update_writer
  on public.admission_leads for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

-- ---------------------------------------------------------------------------
-- admission_lead_followups
-- ---------------------------------------------------------------------------
create table public.admission_lead_followups (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null references public.admission_leads (id) on delete restrict,
  follow_up_type text not null,
  summary text not null,
  outcome text,
  occurred_at timestamptz not null default now(),
  next_follow_up_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint admission_lead_followups_lead_institution_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete restrict,
  constraint admission_lead_followups_type_check check (
    follow_up_type in ('CALL', 'WHATSAPP', 'EMAIL', 'IN_PERSON', 'OTHER')
  ),
  constraint admission_lead_followups_summary_not_blank check (length(btrim(summary)) > 0)
);

comment on table public.admission_lead_followups is
  'Immutable CRM interaction history for admission leads. Logging only; no messaging integrations.';

create index admission_lead_followups_lead_occurred_idx
  on public.admission_lead_followups (lead_id, occurred_at desc);
create index admission_lead_followups_institution_idx
  on public.admission_lead_followups (institution_id, occurred_at desc);

create or replace function public.admission_lead_followups_assert_parents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
begin
  select * into v_lead
  from public.admission_leads
  where id = new.lead_id
    and institution_id = new.institution_id;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: lead was not found in this institution';
  end if;
  if v_lead.status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') and tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_VALIDATION: follow-ups cannot be added to terminal leads';
  end if;
  return new;
end;
$$;

revoke all on function public.admission_lead_followups_assert_parents()
  from public, anon, authenticated;

create trigger admission_lead_followups_assert_parents
before insert on public.admission_lead_followups
for each row execute function public.admission_lead_followups_assert_parents();

alter table public.admission_lead_followups enable row level security;
alter table public.admission_lead_followups force row level security;
revoke all on table public.admission_lead_followups from public, anon, authenticated;
grant select, insert on table public.admission_lead_followups to authenticated;

create policy admission_lead_followups_select_reader
  on public.admission_lead_followups for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_followups_insert_writer
  on public.admission_lead_followups for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

-- ---------------------------------------------------------------------------
-- Atomic create lead + convert lead RPCs
-- ---------------------------------------------------------------------------
create or replace function public.create_admission_lead(
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_programme_id uuid,
  p_admission_program_offering_id uuid,
  p_source text,
  p_enquiry_summary text,
  p_assigned_to_user_id uuid,
  p_next_follow_up_at timestamptz
)
returns public.admission_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_leads%rowtype;
  v_number text;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;

  v_number := public.admissions_next_lead_number(v_inst);

  insert into public.admission_leads (
    institution_id, lead_number,
    first_name, middle_name, last_name,
    email, mobile, alternate_mobile,
    programme_id, admission_program_offering_id,
    source, status, assigned_to_user_id, enquiry_summary, next_follow_up_at,
    created_by, updated_by
  ) values (
    v_inst, v_number,
    btrim(p_first_name), nullif(btrim(coalesce(p_middle_name, '')), ''), btrim(p_last_name),
    nullif(lower(btrim(coalesce(p_email, ''))), ''), btrim(p_mobile),
    nullif(btrim(coalesce(p_alternate_mobile, '')), ''),
    p_programme_id, p_admission_program_offering_id,
    coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'OTHER'),
    'NEW', p_assigned_to_user_id,
    nullif(btrim(coalesce(p_enquiry_summary, '')), ''),
    p_next_follow_up_at,
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CREATED',
    'ADMISSION_LEAD',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'lead_number', v_row.lead_number,
      'status', v_row.status,
      'source', v_row.source,
      'assigned_to_user_id', v_row.assigned_to_user_id
    )
  );

  return v_row;
end;
$$;

revoke all on function public.create_admission_lead(
  text, text, text, text, text, text, uuid, uuid, text, text, uuid, timestamptz
) from public, anon;
grant execute on function public.create_admission_lead(
  text, text, text, text, text, text, uuid, uuid, text, text, uuid, timestamptz
) to authenticated;

create or replace function public.convert_admission_lead(
  p_lead_id uuid,
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_create_applicant boolean,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_date_of_birth date
)
returns public.admission_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_application public.admission_applications%rowtype;
  v_offering_id uuid;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access to create applications';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;

  -- Idempotent convert: already converted returns existing row.
  if v_lead.status = 'CONVERTED' then
    return v_lead;
  end if;

  if v_lead.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') then
    raise exception 'ADMISSIONS_VALIDATION: only open leads can be converted';
  end if;

  v_offering_id := coalesce(p_admission_program_offering_id, v_lead.admission_program_offering_id);
  if v_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: a programme offering is required for conversion';
  end if;

  if p_create_applicant then
    if length(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: email is required to create an applicant';
    end if;
    insert into public.admission_applicants (
      institution_id, first_name, middle_name, last_name,
      email, mobile, alternate_mobile, date_of_birth, status,
      created_by, updated_by
    ) values (
      v_inst,
      btrim(coalesce(nullif(btrim(coalesce(p_first_name, '')), ''), v_lead.first_name)),
      nullif(btrim(coalesce(p_middle_name, coalesce(v_lead.middle_name, ''))), ''),
      btrim(coalesce(nullif(btrim(coalesce(p_last_name, '')), ''), v_lead.last_name)),
      lower(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))),
      btrim(coalesce(nullif(btrim(coalesce(p_mobile, '')), ''), v_lead.mobile)),
      nullif(btrim(coalesce(p_alternate_mobile, coalesce(v_lead.alternate_mobile, ''))), ''),
      p_date_of_birth,
      'ACTIVE',
      auth.uid(), auth.uid()
    )
    returning * into v_applicant;

    perform public.admissions_crm_write_required_audit(
      'APPLICANT_CREATED',
      'ADMISSION_APPLICANT',
      v_applicant.id,
      null,
      jsonb_build_object(
        'id', v_applicant.id,
        'email', v_applicant.email,
        'mobile', v_applicant.mobile,
        'status', v_applicant.status
      )
    );
  else
    if p_applicant_id is null then
      raise exception 'ADMISSIONS_VALIDATION: applicant is required when not creating a new applicant';
    end if;
    select * into v_applicant
    from public.admission_applicants
    where id = p_applicant_id
      and institution_id = v_inst
      and status = 'ACTIVE';
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: applicant was not found in this institution';
    end if;
  end if;

  -- Reuse Phase 3A application RPC (number + audit + OPEN offering checks).
  v_application := public.create_admission_application(v_applicant.id, v_offering_id);

  update public.admission_leads
  set status = 'CONVERTED',
      converted_applicant_id = v_applicant.id,
      converted_application_id = v_application.id,
      converted_at = now(),
      admission_program_offering_id = v_offering_id,
      programme_id = coalesce(programme_id, (
        select programme_id from public.admission_program_offerings where id = v_offering_id
      )),
      next_follow_up_at = null,
      updated_by = auth.uid()
  where id = v_lead.id
    and institution_id = v_inst
  returning * into v_lead;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CONVERTED',
    'ADMISSION_LEAD',
    v_lead.id,
    jsonb_build_object(
      'id', p_lead_id,
      'lead_number', v_lead.lead_number,
      'status', 'PRE_CONVERT'
    ),
    jsonb_build_object(
      'id', v_lead.id,
      'lead_number', v_lead.lead_number,
      'status', v_lead.status,
      'converted_applicant_id', v_lead.converted_applicant_id,
      'converted_application_id', v_lead.converted_application_id,
      'converted_at', v_lead.converted_at
    )
  );

  return v_lead;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.convert_admission_lead(
  uuid, uuid, uuid, boolean, text, text, text, text, text, text, date
) from public, anon;
grant execute on function public.convert_admission_lead(
  uuid, uuid, uuid, boolean, text, text, text, text, text, text, date
) to authenticated;
