-- Closing / conversion source + Duplicate Inbox for college ops.
-- Additive / non-destructive. Preserves primary acquisition and existing attributions.
-- Tenant-scoped via institution_id + RLS.

-- ---------------------------------------------------------------------------
-- Closing / conversion source on canonical lead
-- ---------------------------------------------------------------------------
alter table public.admission_leads
  add column if not exists closing_source_id uuid,
  add column if not exists closing_source_set_by uuid references public.users (id) on delete set null,
  add column if not exists closing_source_set_at timestamptz,
  add column if not exists closing_source_note text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_leads_closing_source_fkey'
  ) then
    alter table public.admission_leads
      add constraint admission_leads_closing_source_fkey
      foreign key (closing_source_id, institution_id)
      references public.admission_lead_sources (id, institution_id)
      on delete restrict;
  end if;
end $$;

create index if not exists admission_leads_inst_closing_source_idx
  on public.admission_leads (institution_id, closing_source_id)
  where closing_source_id is not null;

comment on column public.admission_leads.closing_source_id is
  'Authorised conversion/closing source. Independent of primary acquisition and latest touchpoint.';

-- Append-only audit of closing-source confirmations
create table if not exists public.admission_lead_closing_source_changes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  previous_source_id uuid,
  new_source_id uuid not null,
  note text,
  set_by uuid references public.users (id) on delete set null,
  set_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint admission_lead_closing_source_changes_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete cascade,
  constraint admission_lead_closing_source_changes_new_source_fkey
    foreign key (new_source_id, institution_id)
    references public.admission_lead_sources (id, institution_id)
    on delete restrict
);

create index if not exists admission_lead_closing_source_changes_lead_idx
  on public.admission_lead_closing_source_changes (lead_id, set_at desc);

alter table public.admission_lead_closing_source_changes enable row level security;
alter table public.admission_lead_closing_source_changes force row level security;
revoke all on table public.admission_lead_closing_source_changes from public, anon;

create policy admission_lead_closing_source_changes_select
  on public.admission_lead_closing_source_changes for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );

create policy admission_lead_closing_source_changes_insert
  on public.admission_lead_closing_source_changes for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_source_manager()
  );

grant select, insert on table public.admission_lead_closing_source_changes to authenticated;

-- ---------------------------------------------------------------------------
-- Duplicate Inbox (college-visible vendor/import/integration duplicates)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_duplicate_submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  status text not null default 'AUTO_MATCHED',
  duplicate_type text not null default 'IMPORT',
  match_reason text,
  incoming_first_name text,
  incoming_last_name text,
  incoming_mobile text,
  incoming_email text,
  source_code text,
  source_id uuid,
  vendor_label text,
  import_batch_id uuid,
  import_row_id uuid,
  intake_event_id uuid,
  existing_lead_id uuid,
  attribution_id uuid,
  received_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.users (id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_lead_duplicate_submissions_status_check check (
    status in ('AUTO_MATCHED', 'NEEDS_REVIEW', 'RESOLVED', 'NOT_DUPLICATE')
  ),
  constraint admission_lead_duplicate_submissions_type_check check (
    duplicate_type in ('IMPORT', 'INTEGRATION', 'VENDOR', 'WITHIN_FILE', 'OTHER')
  ),
  constraint admission_lead_duplicate_submissions_lead_fkey
    foreign key (existing_lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete set null
);

comment on table public.admission_lead_duplicate_submissions is
  'College Duplicate Inbox. Records vendor/import/integration submissions that matched an existing canonical lead. Never exposed to vendors with CRM internals.';

create index if not exists admission_lead_duplicate_submissions_inst_received_idx
  on public.admission_lead_duplicate_submissions (institution_id, received_at desc);

create index if not exists admission_lead_duplicate_submissions_inst_status_idx
  on public.admission_lead_duplicate_submissions (institution_id, status, received_at desc);

create index if not exists admission_lead_duplicate_submissions_lead_idx
  on public.admission_lead_duplicate_submissions (existing_lead_id, received_at desc)
  where existing_lead_id is not null;

create unique index if not exists admission_lead_duplicate_submissions_import_row_uidx
  on public.admission_lead_duplicate_submissions (import_row_id)
  where import_row_id is not null;

create unique index if not exists admission_lead_duplicate_submissions_intake_uidx
  on public.admission_lead_duplicate_submissions (intake_event_id)
  where intake_event_id is not null;

create trigger admission_lead_duplicate_submissions_set_updated_at
before update on public.admission_lead_duplicate_submissions
for each row execute function public.set_updated_at();

alter table public.admission_lead_duplicate_submissions enable row level security;
alter table public.admission_lead_duplicate_submissions force row level security;
revoke all on table public.admission_lead_duplicate_submissions from public, anon;

-- College ops + source managers only (not vendors / marketing / counsellors by default).
create policy admission_lead_duplicate_submissions_select
  on public.admission_lead_duplicate_submissions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );

create policy admission_lead_duplicate_submissions_insert
  on public.admission_lead_duplicate_submissions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  );

create policy admission_lead_duplicate_submissions_update
  on public.admission_lead_duplicate_submissions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_lead_source_manager()
    )
  );

grant select, insert, update on table public.admission_lead_duplicate_submissions to authenticated;

-- Vendors remain staff readers for operational tables they need, but app layer
-- must not expose full Lead CRM. No RLS change to is_admissions_leads_reader here
-- to avoid breaking import/intake service paths that rely on staff identity.
