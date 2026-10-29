-- ISSM College OS
-- Admissions Vendor Portal — membership, RLS scoping, VENDOR_PORTAL provider.
-- Additive only. Reuses admission_vendors + intake receipts (VR- codes).
-- Does NOT create parallel lead tables. Does NOT grant Admissions staff roles.
-- Vendor portal auth = public.users + admission_vendor_memberships (separate from staff).

-- ---------------------------------------------------------------------------
-- Vendor status: allow SUSPENDED
-- ---------------------------------------------------------------------------
alter table public.admission_vendors
  drop constraint if exists admission_vendors_status_check;

alter table public.admission_vendors
  add constraint admission_vendors_status_check
  check (status in ('ACTIVE', 'INACTIVE', 'SUSPENDED'));

-- ---------------------------------------------------------------------------
-- Provider: VENDOR_PORTAL (authenticated portal submissions)
-- ---------------------------------------------------------------------------
alter table public.admission_integrations
  drop constraint if exists admission_integrations_provider_check;

alter table public.admission_integrations
  add constraint admission_integrations_provider_check check (
    provider in (
      'META_LEAD_ADS',
      'GOOGLE_ADS_LEAD_FORMS',
      'GOOGLE_SHEETS',
      'WEBSITE_API',
      'SHIKSHA',
      'COLLEGEDUNIA',
      'CAREERS360',
      'COLLEGEDEKHO',
      'GETMYUNI',
      'OTHER_LEAD_SOURCE',
      'VENDOR_PORTAL'
    )
  );

alter table public.admission_integration_intake_events
  drop constraint if exists admission_integration_intake_events_provider_check;

alter table public.admission_integration_intake_events
  add constraint admission_integration_intake_events_provider_check check (
    provider in (
      'META_LEAD_ADS',
      'GOOGLE_ADS_LEAD_FORMS',
      'GOOGLE_SHEETS',
      'WEBSITE_API',
      'MANUAL_IMPORT',
      'SHIKSHA',
      'COLLEGEDUNIA',
      'CAREERS360',
      'COLLEGEDEKHO',
      'GETMYUNI',
      'OTHER_LEAD_SOURCE',
      'VENDOR_PORTAL'
    )
  );

-- ---------------------------------------------------------------------------
-- Vendor user membership (NOT admissions_staff_memberships)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_vendor_memberships (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  vendor_id uuid not null,
  user_id uuid not null references public.users (id) on delete restrict,
  status text not null default 'ACTIVE',
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_vendor_memberships_status_check
    check (status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  constraint admission_vendor_memberships_vendor_inst_fkey
    foreign key (vendor_id, institution_id)
    references public.admission_vendors (id, institution_id)
    on delete restrict,
  constraint admission_vendor_memberships_inst_user_uidx
    unique (institution_id, user_id),
  constraint admission_vendor_memberships_inst_vendor_user_uidx
    unique (institution_id, vendor_id, user_id)
);

create index if not exists admission_vendor_memberships_vendor_idx
  on public.admission_vendor_memberships (vendor_id, status);

create index if not exists admission_vendor_memberships_user_idx
  on public.admission_vendor_memberships (user_id, status);

create trigger admission_vendor_memberships_set_updated_at
before update on public.admission_vendor_memberships
for each row execute function public.set_updated_at();

comment on table public.admission_vendor_memberships is
  'Vendor Portal access binding. Separate from admissions_staff_memberships. Never grants Lead CRM / staff roles.';

-- List performance index for portal submissions
create index if not exists admission_integration_intake_events_vendor_received_idx
  on public.admission_integration_intake_events (institution_id, vendor_id, received_at desc)
  where vendor_id is not null;

-- ---------------------------------------------------------------------------
-- Portal helpers
-- ---------------------------------------------------------------------------
create or replace function public.current_active_vendor_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.vendor_id
  from public.admission_vendor_memberships m
  join public.admission_vendors v
    on v.id = m.vendor_id
   and v.institution_id = m.institution_id
  join public.users u
    on u.id = m.user_id
  where m.user_id = auth.uid()
    and m.institution_id = public.current_app_user_institution_id()
    and m.status = 'ACTIVE'
    and v.status = 'ACTIVE'
    and u.status = 'ACTIVE'
  limit 1;
$$;

create or replace function public.is_active_vendor_portal_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_active_vendor_id() is not null;
$$;

revoke all on function public.current_active_vendor_id() from public, anon;
revoke all on function public.is_active_vendor_portal_user() from public, anon;
grant execute on function public.current_active_vendor_id() to authenticated;
grant execute on function public.is_active_vendor_portal_user() to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: memberships
-- ---------------------------------------------------------------------------
alter table public.admission_vendor_memberships enable row level security;
alter table public.admission_vendor_memberships force row level security;
revoke all on table public.admission_vendor_memberships from public, anon;

create policy admission_vendor_memberships_select on public.admission_vendor_memberships
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or user_id = auth.uid()
    )
  );

create policy admission_vendor_memberships_insert on public.admission_vendor_memberships
  for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_vendor_memberships_update on public.admission_vendor_memberships
  for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

-- No delete policy — deactivate/suspend instead.
grant select, insert, update on table public.admission_vendor_memberships to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: vendors — own row for portal users
-- ---------------------------------------------------------------------------
drop policy if exists admission_vendors_select on public.admission_vendors;

create policy admission_vendors_select on public.admission_vendors
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
      or id = public.current_active_vendor_id()
    )
  );

-- ---------------------------------------------------------------------------
-- RLS: intake events — vendor may read own vendor_id rows only
-- ---------------------------------------------------------------------------
drop policy if exists admission_integration_intake_events_select on public.admission_integration_intake_events;

create policy admission_integration_intake_events_select on public.admission_integration_intake_events
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
      or (
        vendor_id is not null
        and vendor_id = public.current_active_vendor_id()
      )
    )
  );
