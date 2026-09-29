-- Admissions Lead Source Integrations — common intake infrastructure
-- Additive only. Secrets live in a service-role-only table (never granted to authenticated).

-- ---------------------------------------------------------------------------
-- Extend lead sources for integrations (preserve existing values)
-- ---------------------------------------------------------------------------
alter table public.admission_leads
  drop constraint if exists admission_leads_source_check;

alter table public.admission_leads
  add constraint admission_leads_source_check check (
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
      'META_LEAD_ADS',
      'GOOGLE_ADS',
      'GOOGLE_SHEETS',
      'MANUAL_IMPORT',
      'OTHER'
    )
  );

alter table public.admission_lead_import_batches
  drop constraint if exists admission_lead_import_batches_source_check;

alter table public.admission_lead_import_batches
  add constraint admission_lead_import_batches_source_check check (
    fixed_source is null
    or fixed_source in (
      'WEBSITE', 'WALK_IN', 'PHONE', 'WHATSAPP', 'EMAIL',
      'COLLEGE_EVENT', 'REFERRAL', 'SOCIAL_MEDIA', 'CAMPAIGN',
      'META_LEAD_ADS', 'GOOGLE_ADS', 'GOOGLE_SHEETS', 'MANUAL_IMPORT', 'OTHER'
    )
  );

-- Optional external reference columns on leads (safe metadata only)
alter table public.admission_leads
  add column if not exists external_provider text;

alter table public.admission_leads
  add column if not exists external_lead_id text;

alter table public.admission_leads
  add column if not exists external_form_or_campaign text;

alter table public.admission_leads
  add column if not exists intake_received_at timestamptz;

create unique index if not exists admission_leads_inst_external_uidx
  on public.admission_leads (institution_id, external_provider, external_lead_id)
  where external_provider is not null and external_lead_id is not null;

-- ---------------------------------------------------------------------------
-- Integration configuration (no secrets)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integrations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  provider text not null,
  display_name text not null,
  status text not null default 'DISCONNECTED',
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  secrets_configured boolean not null default false,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_error_category text,
  last_error_summary text,
  received_count integer not null default 0,
  created_count integer not null default 0,
  duplicate_count integer not null default 0,
  invalid_count integer not null default 0,
  failed_count integer not null default 0,
  created_by uuid references public.users (id) on delete set null,
  updated_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_integrations_provider_check check (
    provider in ('META_LEAD_ADS', 'GOOGLE_ADS_LEAD_FORMS', 'GOOGLE_SHEETS', 'WEBSITE_API')
  ),
  constraint admission_integrations_status_check check (
    status in ('CONNECTED', 'DISCONNECTED', 'ERROR', 'DISABLED')
  ),
  constraint admission_integrations_name_not_blank check (length(btrim(display_name)) > 0),
  constraint admission_integrations_counts_check check (
    received_count >= 0
    and created_count >= 0
    and duplicate_count >= 0
    and invalid_count >= 0
    and failed_count >= 0
  ),
  constraint admission_integrations_inst_provider_name_uidx
    unique (institution_id, provider, display_name)
);

create unique index if not exists admission_integrations_id_inst_uidx
  on public.admission_integrations (id, institution_id);

create index if not exists admission_integrations_inst_provider_idx
  on public.admission_integrations (institution_id, provider, enabled);

create trigger admission_integrations_set_updated_at
before update on public.admission_integrations
for each row execute function public.set_updated_at();

alter table public.admission_integrations enable row level security;
alter table public.admission_integrations force row level security;
revoke all on table public.admission_integrations from public, anon;

create policy admission_integrations_select on public.admission_integrations
  for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_integrations_insert on public.admission_integrations
  for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_integrations_update on public.admission_integrations
  for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_integrations to authenticated;

-- ---------------------------------------------------------------------------
-- Secrets (service role only — never grant to authenticated/anon)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integration_secrets (
  integration_id uuid primary key
    references public.admission_integrations (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  secret_payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete set null,
  constraint admission_integration_secrets_inst_fkey
    foreign key (integration_id, institution_id)
    references public.admission_integrations (id, institution_id)
    on delete cascade
);

alter table public.admission_integration_secrets enable row level security;
alter table public.admission_integration_secrets force row level security;
revoke all on table public.admission_integration_secrets from public, anon, authenticated;
-- No policies for authenticated — service role only bypasses RLS.

-- ---------------------------------------------------------------------------
-- Field / programme mappings
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integration_field_mappings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  integration_id uuid not null,
  external_field text not null,
  issm_field text not null,
  created_at timestamptz not null default now(),
  constraint admission_integration_field_mappings_inst_fkey
    foreign key (integration_id, institution_id)
    references public.admission_integrations (id, institution_id)
    on delete cascade,
  constraint admission_integration_field_mappings_issm_check check (
    issm_field in (
      'first_name', 'last_name', 'middle_name', 'full_name',
      'mobile', 'email', 'programme_code', 'offering_code',
      'source', 'enquiry_summary', 'external_form_or_campaign', 'ignore'
    )
  ),
  constraint admission_integration_field_mappings_unique
    unique (integration_id, external_field)
);

create index if not exists admission_integration_field_mappings_integration_idx
  on public.admission_integration_field_mappings (integration_id);

alter table public.admission_integration_field_mappings enable row level security;
alter table public.admission_integration_field_mappings force row level security;
revoke all on table public.admission_integration_field_mappings from public, anon;

create policy admission_integration_field_mappings_select
  on public.admission_integration_field_mappings for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_integration_field_mappings_write
  on public.admission_integration_field_mappings for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update, delete on table public.admission_integration_field_mappings to authenticated;

create table if not exists public.admission_integration_programme_mappings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  integration_id uuid not null,
  external_value text not null,
  programme_id uuid references public.programmes (id) on delete restrict,
  admission_program_offering_id uuid
    references public.admission_program_offerings (id) on delete restrict,
  default_source text,
  created_at timestamptz not null default now(),
  constraint admission_integration_programme_mappings_inst_fkey
    foreign key (integration_id, institution_id)
    references public.admission_integrations (id, institution_id)
    on delete cascade
);

create unique index if not exists admission_integration_programme_mappings_unique
  on public.admission_integration_programme_mappings (integration_id, lower(btrim(external_value)));

alter table public.admission_integration_programme_mappings enable row level security;
alter table public.admission_integration_programme_mappings force row level security;
revoke all on table public.admission_integration_programme_mappings from public, anon;

create policy admission_integration_programme_mappings_all
  on public.admission_integration_programme_mappings for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update, delete on table public.admission_integration_programme_mappings to authenticated;

-- ---------------------------------------------------------------------------
-- Intake events (idempotency + monitor history)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integration_intake_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  integration_id uuid,
  provider text not null,
  external_lead_id text,
  idempotency_key text not null,
  result text not null,
  error_category text,
  error_summary text,
  lead_id uuid references public.admission_leads (id) on delete set null,
  existing_lead_id uuid references public.admission_leads (id) on delete set null,
  form_or_campaign text,
  source text,
  assignment_mode text,
  assigned_to_user_id uuid references public.users (id) on delete set null,
  received_at timestamptz not null default now(),
  processed_at timestamptz not null default now(),
  constraint admission_integration_intake_events_provider_check check (
    provider in (
      'META_LEAD_ADS', 'GOOGLE_ADS_LEAD_FORMS', 'GOOGLE_SHEETS',
      'WEBSITE_API', 'MANUAL_IMPORT'
    )
  ),
  constraint admission_integration_intake_events_result_check check (
    result in ('CREATED', 'DUPLICATE', 'INVALID', 'FAILED', 'SUCCESS_BATCH')
  ),
  constraint admission_integration_intake_events_idempotency_uidx
    unique (institution_id, provider, idempotency_key)
);

create index if not exists admission_integration_intake_events_inst_received_idx
  on public.admission_integration_intake_events (institution_id, received_at desc);

create index if not exists admission_integration_intake_events_integration_idx
  on public.admission_integration_intake_events (integration_id, received_at desc);

alter table public.admission_integration_intake_events enable row level security;
alter table public.admission_integration_intake_events force row level security;
revoke all on table public.admission_integration_intake_events from public, anon;

create policy admission_integration_intake_events_select
  on public.admission_integration_intake_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

-- Inserts happen via service role / controlled writers; authenticated managers may insert for manual sync markers
create policy admission_integration_intake_events_insert
  on public.admission_integration_intake_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert on table public.admission_integration_intake_events to authenticated;

-- ---------------------------------------------------------------------------
-- Google Sheets sync cursor
-- ---------------------------------------------------------------------------
create table if not exists public.admission_integration_sheet_cursors (
  integration_id uuid primary key,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  spreadsheet_id text not null,
  sheet_name text not null default 'Sheet1',
  last_processed_row integer not null default 1,
  last_sync_at timestamptz,
  last_sync_status text,
  updated_at timestamptz not null default now(),
  constraint admission_integration_sheet_cursors_inst_fkey
    foreign key (integration_id, institution_id)
    references public.admission_integrations (id, institution_id)
    on delete cascade,
  constraint admission_integration_sheet_cursors_row_check check (last_processed_row >= 1)
);

alter table public.admission_integration_sheet_cursors enable row level security;
alter table public.admission_integration_sheet_cursors force row level security;
revoke all on table public.admission_integration_sheet_cursors from public, anon;

create policy admission_integration_sheet_cursors_all
  on public.admission_integration_sheet_cursors for all to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_integration_sheet_cursors to authenticated;

-- ---------------------------------------------------------------------------
-- CRM event types for intake timeline (extend existing check via recreate)
-- ---------------------------------------------------------------------------
-- admission_lead_crm_events may already exist from MIS; extend allowed types safely.
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'admission_lead_crm_events'
  ) then
    alter table public.admission_lead_crm_events
      drop constraint if exists admission_lead_crm_events_type_check;
    alter table public.admission_lead_crm_events
      add constraint admission_lead_crm_events_type_check check (
        event_type in (
          'FOLLOW_UP_CREATED',
          'FOLLOW_UP_RESCHEDULED',
          'FOLLOW_UP_COMPLETED',
          'FOLLOW_UP_CANCELLED',
          'CALL_LOGGED',
          'TASK_CREATED',
          'TASK_COMPLETED',
          'TASK_CANCELLED',
          'LEAD_RECEIVED',
          'LEAD_IMPORTED',
          'LEAD_CREATED_FROM_INTEGRATION',
          'INTEGRATION_DUPLICATE'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Service-role intake lead creation (no session auth — callers authorize first)
-- ---------------------------------------------------------------------------
create or replace function public.create_admission_lead_via_intake(
  p_institution_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_programme_id uuid,
  p_admission_program_offering_id uuid,
  p_source text,
  p_enquiry_summary text,
  p_external_provider text,
  p_external_lead_id text,
  p_external_form_or_campaign text,
  p_intake_received_at timestamptz
)
returns public.admission_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.admission_leads%rowtype;
  v_number text;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if btrim(coalesce(p_first_name, '')) = '' or btrim(coalesce(p_last_name, '')) = '' then
    raise exception 'ADMISSIONS_VALIDATION: name is required';
  end if;
  if btrim(coalesce(p_mobile, '')) = '' then
    raise exception 'ADMISSIONS_VALIDATION: mobile is required';
  end if;

  v_number := public.admissions_next_lead_number(p_institution_id);

  insert into public.admission_leads (
    institution_id, lead_number,
    first_name, middle_name, last_name,
    email, mobile,
    programme_id, admission_program_offering_id,
    source, status, enquiry_summary,
    external_provider, external_lead_id, external_form_or_campaign, intake_received_at,
    created_by, updated_by
  ) values (
    p_institution_id, v_number,
    btrim(p_first_name), nullif(btrim(coalesce(p_middle_name, '')), ''), btrim(p_last_name),
    nullif(lower(btrim(coalesce(p_email, ''))), ''), btrim(p_mobile),
    p_programme_id, p_admission_program_offering_id,
    coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'OTHER'),
    'NEW',
    nullif(btrim(coalesce(p_enquiry_summary, '')), ''),
    nullif(btrim(coalesce(p_external_provider, '')), ''),
    nullif(btrim(coalesce(p_external_lead_id, '')), ''),
    nullif(btrim(coalesce(p_external_form_or_campaign, '')), ''),
    coalesce(p_intake_received_at, now()),
    null, null
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_admission_lead_via_intake(
  uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz
) from public, anon, authenticated;
-- service_role executes via owner privileges / explicit grant when available

-- Round-robin assignee for intake (institution-scoped, no session auth)
create or replace function public.admissions_next_round_robin_assignee_intake(
  p_institution_id uuid,
  p_eligible_user_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last uuid;
  v_sorted uuid[];
  v_idx integer;
  v_next uuid;
  v_i integer;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if p_eligible_user_ids is null or coalesce(array_length(p_eligible_user_ids, 1), 0) = 0 then
    return null;
  end if;

  select array_agg(u order by u::text)
    into v_sorted
  from unnest(p_eligible_user_ids) as u;

  insert into public.admission_lead_round_robin_state (institution_id, last_user_id, updated_at)
  values (p_institution_id, null, now())
  on conflict (institution_id) do nothing;

  select last_user_id into v_last
  from public.admission_lead_round_robin_state
  where institution_id = p_institution_id
  for update;

  v_idx := 0;
  if v_last is not null then
    for v_i in 1 .. array_length(v_sorted, 1) loop
      if v_sorted[v_i] = v_last then
        v_idx := v_i;
        exit;
      end if;
    end loop;
  end if;

  if v_idx = 0 or v_idx = array_length(v_sorted, 1) then
    v_next := v_sorted[1];
  else
    v_next := v_sorted[v_idx + 1];
  end if;

  update public.admission_lead_round_robin_state
  set last_user_id = v_next,
      updated_at = now()
  where institution_id = p_institution_id;

  return v_next;
end;
$$;

revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])
  from public, anon, authenticated;
