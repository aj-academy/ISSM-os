-- Bulk Lead Intake + Assignment Engine
-- Additive only. Does not alter admission_leads core columns.
-- priority / city / campaign columns are intentionally NOT added (not in core schema).

-- ---------------------------------------------------------------------------
-- Manager/admin helper (import + assignment config; excludes COUNSELLOR)
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_lead_ops_manager()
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

revoke all on function public.is_admissions_lead_ops_manager() from public, anon;
grant execute on function public.is_admissions_lead_ops_manager() to authenticated;

-- ---------------------------------------------------------------------------
-- Import batches
-- ---------------------------------------------------------------------------
create table public.admission_lead_import_batches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  source_filename text not null,
  fixed_source text,
  status text not null default 'PREVIEWED',
  total_rows integer not null default 0,
  valid_rows integer not null default 0,
  duplicate_rows integer not null default 0,
  invalid_rows integer not null default 0,
  accepted_rows integer not null default 0,
  failure_message text,
  uploaded_by uuid references public.users (id) on delete restrict,
  uploaded_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_lead_import_batches_status_check check (
    status in ('PREVIEWED', 'IMPORTING', 'COMPLETED', 'FAILED', 'CANCELLED')
  ),
  constraint admission_lead_import_batches_filename_not_blank check (length(btrim(source_filename)) > 0),
  constraint admission_lead_import_batches_counts_check check (
    total_rows >= 0
    and valid_rows >= 0
    and duplicate_rows >= 0
    and invalid_rows >= 0
    and accepted_rows >= 0
    and valid_rows + duplicate_rows + invalid_rows = total_rows
  ),
  constraint admission_lead_import_batches_source_check check (
    fixed_source is null
    or fixed_source in (
      'WEBSITE', 'WALK_IN', 'PHONE', 'WHATSAPP', 'EMAIL',
      'COLLEGE_EVENT', 'REFERRAL', 'SOCIAL_MEDIA', 'CAMPAIGN', 'OTHER'
    )
  ),
  constraint admission_lead_import_batches_id_inst_key unique (id, institution_id)
);

create index admission_lead_import_batches_inst_uploaded_idx
  on public.admission_lead_import_batches (institution_id, uploaded_at desc);

alter table public.admission_lead_import_batches enable row level security;
alter table public.admission_lead_import_batches force row level security;
revoke all on table public.admission_lead_import_batches from public, anon, authenticated;

create policy admission_lead_import_batches_select
  on public.admission_lead_import_batches for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_lead_import_batches_insert
  on public.admission_lead_import_batches for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_lead_import_batches_update
  on public.admission_lead_import_batches for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_lead_import_batches to authenticated;

-- ---------------------------------------------------------------------------
-- Import rows (sanitized payloads only — no raw file blobs)
-- ---------------------------------------------------------------------------
create table public.admission_lead_import_rows (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  batch_id uuid not null,
  row_number integer not null,
  status text not null,
  validation_reason text,
  match_reason text,
  existing_lead_id uuid,
  created_lead_id uuid,
  assigned_to_user_id uuid,
  sanitized_payload jsonb not null default '{}'::jsonb,
  normalized_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint admission_lead_import_rows_batch_fkey
    foreign key (batch_id, institution_id)
    references public.admission_lead_import_batches (id, institution_id)
    on delete cascade,
  constraint admission_lead_import_rows_status_check check (
    status in ('VALID', 'DUPLICATE', 'INVALID', 'ACCEPTED', 'SKIPPED')
  ),
  constraint admission_lead_import_rows_row_number_check check (row_number >= 1),
  constraint admission_lead_import_rows_unique_row unique (batch_id, row_number)
);

create index admission_lead_import_rows_batch_status_idx
  on public.admission_lead_import_rows (batch_id, status);

alter table public.admission_lead_import_rows enable row level security;
alter table public.admission_lead_import_rows force row level security;
revoke all on table public.admission_lead_import_rows from public, anon, authenticated;

create policy admission_lead_import_rows_select
  on public.admission_lead_import_rows for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

create policy admission_lead_import_rows_insert
  on public.admission_lead_import_rows for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_lead_import_rows_update
  on public.admission_lead_import_rows for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_lead_import_rows to authenticated;

-- ---------------------------------------------------------------------------
-- Assignment settings (one row per institution)
-- ---------------------------------------------------------------------------
create table public.admission_lead_assignment_settings (
  institution_id uuid primary key references public.institutions (id) on delete restrict,
  mode text not null default 'MANUAL',
  fallback_mode text not null default 'MANUAL',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_lead_assignment_settings_mode_check check (
    mode in ('MANUAL', 'ROUND_ROBIN', 'LOAD_BALANCED', 'PROGRAMME_BASED')
  ),
  constraint admission_lead_assignment_settings_fallback_check check (
    fallback_mode in ('MANUAL', 'LOAD_BALANCED')
  )
);

alter table public.admission_lead_assignment_settings enable row level security;
alter table public.admission_lead_assignment_settings force row level security;
revoke all on table public.admission_lead_assignment_settings from public, anon, authenticated;

create policy admission_lead_assignment_settings_select
  on public.admission_lead_assignment_settings for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_assignment_settings_upsert
  on public.admission_lead_assignment_settings for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_lead_assignment_settings_update
  on public.admission_lead_assignment_settings for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_lead_assignment_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Programme / offering routing rules
-- ---------------------------------------------------------------------------
create table public.admission_lead_assignment_programme_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  programme_id uuid references public.programmes (id) on delete cascade,
  admission_program_offering_id uuid references public.admission_program_offerings (id) on delete cascade,
  assignee_user_id uuid not null references public.users (id) on delete restrict,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_lead_assignment_programme_rules_status_check check (
    status in ('ACTIVE', 'INACTIVE')
  ),
  constraint admission_lead_assignment_programme_rules_target_check check (
    programme_id is not null or admission_program_offering_id is not null
  )
);

create unique index admission_lead_assignment_programme_rules_offering_uidx
  on public.admission_lead_assignment_programme_rules (institution_id, admission_program_offering_id)
  where admission_program_offering_id is not null and status = 'ACTIVE';

create unique index admission_lead_assignment_programme_rules_programme_uidx
  on public.admission_lead_assignment_programme_rules (institution_id, programme_id)
  where admission_program_offering_id is null and programme_id is not null and status = 'ACTIVE';

alter table public.admission_lead_assignment_programme_rules enable row level security;
alter table public.admission_lead_assignment_programme_rules force row level security;
revoke all on table public.admission_lead_assignment_programme_rules from public, anon, authenticated;

create policy admission_lead_assignment_programme_rules_select
  on public.admission_lead_assignment_programme_rules for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_assignment_programme_rules_insert
  on public.admission_lead_assignment_programme_rules for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_lead_assignment_programme_rules_update
  on public.admission_lead_assignment_programme_rules for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_lead_assignment_programme_rules to authenticated;

-- ---------------------------------------------------------------------------
-- Round-robin cursor (concurrency-safe)
-- ---------------------------------------------------------------------------
create table public.admission_lead_round_robin_state (
  institution_id uuid primary key references public.institutions (id) on delete restrict,
  last_user_id uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.admission_lead_round_robin_state enable row level security;
alter table public.admission_lead_round_robin_state force row level security;
revoke all on table public.admission_lead_round_robin_state from public, anon, authenticated;
-- No direct client access; only security definer RPC.

-- ---------------------------------------------------------------------------
-- Assignment events (durable ownership history)
-- ---------------------------------------------------------------------------
create table public.admission_lead_assignment_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  event_type text not null,
  previous_owner_user_id uuid references public.users (id) on delete set null,
  new_owner_user_id uuid references public.users (id) on delete set null,
  assignment_mode text,
  reason text,
  import_batch_id uuid references public.admission_lead_import_batches (id) on delete set null,
  performed_by uuid references public.users (id) on delete restrict,
  performed_at timestamptz not null default now(),
  constraint admission_lead_assignment_events_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_assignment_events_type_check check (
    event_type in (
      'LEAD_ASSIGNED',
      'LEAD_REASSIGNED',
      'ASSIGNMENT_ENGINE_APPLIED',
      'LEAD_IMPORTED',
      'IMPORT_DUPLICATE',
      'IMPORT_INVALID'
    )
  )
);

create index admission_lead_assignment_events_lead_idx
  on public.admission_lead_assignment_events (lead_id, performed_at desc);

alter table public.admission_lead_assignment_events enable row level security;
alter table public.admission_lead_assignment_events force row level security;
revoke all on table public.admission_lead_assignment_events from public, anon, authenticated;

create policy admission_lead_assignment_events_select
  on public.admission_lead_assignment_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_reader()
  );

create policy admission_lead_assignment_events_insert
  on public.admission_lead_assignment_events for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

grant select, insert on table public.admission_lead_assignment_events to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic round-robin pick among eligible counsellor user ids
-- ---------------------------------------------------------------------------
create or replace function public.admissions_next_round_robin_assignee(
  p_eligible_user_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_last uuid;
  v_sorted uuid[];
  v_idx integer;
  v_next uuid;
  v_i integer;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if p_eligible_user_ids is null or coalesce(array_length(p_eligible_user_ids, 1), 0) = 0 then
    return null;
  end if;

  -- Deterministic order by uuid text
  select array_agg(u order by u::text)
    into v_sorted
  from unnest(p_eligible_user_ids) as u;

  insert into public.admission_lead_round_robin_state (institution_id, last_user_id, updated_at)
  values (v_inst, null, now())
  on conflict (institution_id) do nothing;

  select last_user_id into v_last
  from public.admission_lead_round_robin_state
  where institution_id = v_inst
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
  where institution_id = v_inst;

  return v_next;
end;
$$;

revoke all on function public.admissions_next_round_robin_assignee(uuid[]) from public, anon;
grant execute on function public.admissions_next_round_robin_assignee(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Claim unassigned lead (prevents double assignment race)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_claim_unassigned_lead(
  p_lead_id uuid,
  p_assignee_user_id uuid
)
returns public.admission_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_leads%rowtype;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  update public.admission_leads
  set assigned_to_user_id = p_assignee_user_id,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_lead_id
    and institution_id = v_inst
    and assigned_to_user_id is null
    and status not in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED')
  returning * into v_row;

  if not found then
    raise exception 'ADMISSIONS_CONFLICT: lead is already assigned or unavailable';
  end if;

  return v_row;
end;
$$;

revoke all on function public.admissions_claim_unassigned_lead(uuid, uuid) from public, anon;
grant execute on function public.admissions_claim_unassigned_lead(uuid, uuid) to authenticated;
