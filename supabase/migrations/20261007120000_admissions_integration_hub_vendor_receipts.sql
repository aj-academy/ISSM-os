-- Admissions Integration Hub — vendor receipts & acknowledgements
-- Additive only. Does not drop admission_integration_intake_events.

-- ---------------------------------------------------------------------------
-- Expand provider checks (keep existing values)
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
      'OTHER_LEAD_SOURCE'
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
      'OTHER_LEAD_SOURCE'
    )
  );

-- ---------------------------------------------------------------------------
-- Vendors (institution-scoped)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_vendors (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  contact_email text,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'ACTIVE',
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_vendors_code_not_blank check (length(btrim(code)) > 0),
  constraint admission_vendors_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_vendors_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint admission_vendors_inst_code_uidx unique (institution_id, code)
);

create unique index if not exists admission_vendors_id_inst_uidx
  on public.admission_vendors (id, institution_id);

create index if not exists admission_vendors_inst_idx
  on public.admission_vendors (institution_id, status);

create trigger admission_vendors_set_updated_at
before update on public.admission_vendors
for each row execute function public.set_updated_at();

alter table public.admission_vendors enable row level security;
alter table public.admission_vendors force row level security;
revoke all on table public.admission_vendors from public, anon;

create policy admission_vendors_select on public.admission_vendors
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_vendors_insert on public.admission_vendors
  for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_vendors_update on public.admission_vendors
  for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_vendors_delete on public.admission_vendors
  for delete to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update, delete on table public.admission_vendors to authenticated;

-- Optional vendor link on integrations (composite FK)
alter table public.admission_integrations
  add column if not exists vendor_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_integrations_vendor_inst_fkey'
  ) then
    alter table public.admission_integrations
      add constraint admission_integrations_vendor_inst_fkey
      foreign key (vendor_id, institution_id)
      references public.admission_vendors (id, institution_id)
      on delete set null;
  end if;
end $$;

create index if not exists admission_integrations_vendor_idx
  on public.admission_integrations (institution_id, vendor_id)
  where vendor_id is not null;

-- ---------------------------------------------------------------------------
-- Integration batches (bulk vendor deliveries)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integration_batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  integration_id uuid,
  vendor_id uuid,
  provider text not null,
  external_batch_id text,
  received_count integer not null default 0,
  created_count integer not null default 0,
  duplicate_count integer not null default 0,
  invalid_count integer not null default 0,
  failed_count integer not null default 0,
  acknowledgement_status text not null default 'PENDING',
  received_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_integration_batches_provider_check check (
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
      'OTHER_LEAD_SOURCE'
    )
  ),
  constraint admission_integration_batches_ack_status_check check (
    acknowledgement_status in ('PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED')
  ),
  constraint admission_integration_batches_counts_check check (
    received_count >= 0
    and created_count >= 0
    and duplicate_count >= 0
    and invalid_count >= 0
    and failed_count >= 0
  ),
  constraint admission_integration_batches_inst_fkey
    foreign key (integration_id, institution_id)
    references public.admission_integrations (id, institution_id)
    on delete set null,
  constraint admission_integration_batches_vendor_fkey
    foreign key (vendor_id, institution_id)
    references public.admission_vendors (id, institution_id)
    on delete set null
);

create unique index if not exists admission_integration_batches_id_inst_uidx
  on public.admission_integration_batches (id, institution_id);

create index if not exists admission_integration_batches_inst_received_idx
  on public.admission_integration_batches (institution_id, received_at desc);

create trigger admission_integration_batches_set_updated_at
before update on public.admission_integration_batches
for each row execute function public.set_updated_at();

alter table public.admission_integration_batches enable row level security;
alter table public.admission_integration_batches force row level security;
revoke all on table public.admission_integration_batches from public, anon;

create policy admission_integration_batches_select
  on public.admission_integration_batches for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_integration_batches_write
  on public.admission_integration_batches for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update, delete on table public.admission_integration_batches to authenticated;

-- ---------------------------------------------------------------------------
-- Extend intake events (vendor receipt + acknowledgement fields)
-- ---------------------------------------------------------------------------
alter table public.admission_integration_intake_events
  add column if not exists receipt_code text;

alter table public.admission_integration_intake_events
  add column if not exists vendor_id uuid;

alter table public.admission_integration_intake_events
  add column if not exists source_id text;

alter table public.admission_integration_intake_events
  add column if not exists batch_id uuid;

alter table public.admission_integration_intake_events
  add column if not exists original_payload jsonb;

alter table public.admission_integration_intake_events
  add column if not exists normalized_payload jsonb;

alter table public.admission_integration_intake_events
  add column if not exists acknowledgement_status text;

alter table public.admission_integration_intake_events
  add column if not exists acknowledgement_channel text;

alter table public.admission_integration_intake_events
  add column if not exists acknowledgement_sent_at timestamptz;

alter table public.admission_integration_intake_events
  add column if not exists acknowledgement_error text;

alter table public.admission_integration_intake_events
  add column if not exists trace_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_integration_intake_events_ack_status_check'
  ) then
    alter table public.admission_integration_intake_events
      add constraint admission_integration_intake_events_ack_status_check check (
        acknowledgement_status is null
        or acknowledgement_status in ('PENDING', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED')
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_integration_intake_events_vendor_fkey'
  ) then
    alter table public.admission_integration_intake_events
      add constraint admission_integration_intake_events_vendor_fkey
      foreign key (vendor_id, institution_id)
      references public.admission_vendors (id, institution_id)
      on delete set null;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_integration_intake_events_batch_fkey'
  ) then
    alter table public.admission_integration_intake_events
      add constraint admission_integration_intake_events_batch_fkey
      foreign key (batch_id, institution_id)
      references public.admission_integration_batches (id, institution_id)
      on delete set null;
  end if;
end $$;

create unique index if not exists admission_integration_intake_events_receipt_code_uidx
  on public.admission_integration_intake_events (institution_id, receipt_code)
  where receipt_code is not null;

-- Required before acknowledgements composite FK
create unique index if not exists admission_integration_intake_events_id_inst_uidx
  on public.admission_integration_intake_events (id, institution_id);

create index if not exists admission_integration_intake_events_vendor_idx
  on public.admission_integration_intake_events (institution_id, vendor_id)
  where vendor_id is not null;

create index if not exists admission_integration_intake_events_batch_idx
  on public.admission_integration_intake_events (institution_id, batch_id)
  where batch_id is not null;

-- ---------------------------------------------------------------------------
-- Vendor receipt code allocator: VR-YYYY-#######
-- ---------------------------------------------------------------------------
create table if not exists public.admission_vendor_receipt_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint admission_vendor_receipt_counters_value_check check (last_value >= 0)
);

alter table public.admission_vendor_receipt_counters enable row level security;
alter table public.admission_vendor_receipt_counters force row level security;
revoke all on table public.admission_vendor_receipt_counters from public, anon, authenticated;

create or replace function public.admissions_next_vendor_receipt_code(p_institution_id uuid)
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

  insert into public.admission_vendor_receipt_counters (
    institution_id, year_label, last_value
  ) values (
    p_institution_id, v_year, 0
  )
  on conflict (institution_id, year_label) do nothing;

  update public.admission_vendor_receipt_counters
  set last_value = last_value + 1,
      updated_at = now()
  where institution_id = p_institution_id
    and year_label = v_year
  returning last_value into v_next;

  if v_next is null then
    raise exception 'ADMISSIONS_VALIDATION: unable to allocate vendor receipt code';
  end if;

  return format('VR-%s-%s', v_year, lpad(v_next::text, 7, '0'));
end;
$$;

revoke all on function public.admissions_next_vendor_receipt_code(uuid)
  from public, anon, authenticated;

comment on function public.admissions_next_vendor_receipt_code(uuid) is
  'SECURITY DEFINER. Allocates VR-YYYY-####### under row lock. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- Vendor acknowledgements (service-role writes; lead-ops select)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_vendor_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  intake_event_id uuid,
  batch_id uuid,
  vendor_id uuid,
  channel text not null default 'EMAIL',
  status text not null default 'QUEUED',
  idempotency_key text not null,
  to_emails text[] not null default '{}'::text[],
  cc_emails text[] not null default '{}'::text[],
  subject text,
  body_text text,
  provider_message_id text,
  error_summary text,
  attempt_count integer not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_vendor_acknowledgements_status_check check (
    status in ('QUEUED', 'SENT', 'FAILED', 'SKIPPED')
  ),
  constraint admission_vendor_acknowledgements_channel_check check (
    channel in ('EMAIL', 'MACHINE', 'BATCH_SUMMARY')
  ),
  constraint admission_vendor_acknowledgements_idempotency_uidx
    unique (institution_id, idempotency_key),
  constraint admission_vendor_acknowledgements_intake_fkey
    foreign key (intake_event_id, institution_id)
    references public.admission_integration_intake_events (id, institution_id)
    on delete set null,
  constraint admission_vendor_acknowledgements_batch_fkey
    foreign key (batch_id, institution_id)
    references public.admission_integration_batches (id, institution_id)
    on delete set null,
  constraint admission_vendor_acknowledgements_vendor_fkey
    foreign key (vendor_id, institution_id)
    references public.admission_vendors (id, institution_id)
    on delete set null
);

create index if not exists admission_vendor_acknowledgements_queue_idx
  on public.admission_vendor_acknowledgements (status, created_at)
  where status = 'QUEUED';

create index if not exists admission_vendor_acknowledgements_inst_idx
  on public.admission_vendor_acknowledgements (institution_id, created_at desc);

create trigger admission_vendor_acknowledgements_set_updated_at
before update on public.admission_vendor_acknowledgements
for each row execute function public.set_updated_at();

alter table public.admission_vendor_acknowledgements enable row level security;
alter table public.admission_vendor_acknowledgements force row level security;
revoke all on table public.admission_vendor_acknowledgements from public, anon, authenticated;

-- Authenticated lead-ops may read; writes are service-role only (no insert/update policies).
create policy admission_vendor_acknowledgements_select
  on public.admission_vendor_acknowledgements for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select on table public.admission_vendor_acknowledgements to authenticated;
