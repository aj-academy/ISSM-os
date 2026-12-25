-- Shared campaign recipient snapshots for Email and WhatsApp Campaigns.
-- Additive only. Do not apply to Production without explicit approval.
-- Preserves institution isolation and Lead Ops RLS.

begin;

create table if not exists public.admission_communication_recipient_snapshots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  channel text not null,
  created_by_user_id uuid not null,
  filter_json jsonb not null default '{}'::jsonb,
  selected_count integer not null default 0,
  eligible_count integer not null default 0,
  excluded_count integer not null default 0,
  invalid_count integer not null default 0,
  duplicate_count integer not null default 0,
  created_at timestamptz not null default now(),
  constraint admission_communication_recipient_snapshots_channel_check
    check (channel in ('EMAIL', 'WHATSAPP')),
  constraint admission_communication_recipient_snapshots_counts_check
    check (
      selected_count >= 0
      and eligible_count >= 0
      and excluded_count >= 0
      and invalid_count >= 0
      and duplicate_count >= 0
    )
);

create table if not exists public.admission_communication_recipient_snapshot_rows (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.admission_communication_recipient_snapshots (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  lead_number text,
  display_name text,
  address_normalized text,
  eligible boolean not null default false,
  exclusion_reason text,
  created_at timestamptz not null default now(),
  constraint admission_communication_recipient_snapshot_rows_reason_check
    check (
      exclusion_reason is null
      or exclusion_reason in ('DELETED', 'INVALID', 'DUPLICATE', 'OPTED_OUT', 'NO_CONSENT', 'UNAUTHORIZED')
    )
);

create index if not exists admission_communication_recipient_snapshots_inst_created_idx
  on public.admission_communication_recipient_snapshots (institution_id, created_at desc);

create index if not exists admission_communication_recipient_snapshot_rows_snapshot_idx
  on public.admission_communication_recipient_snapshot_rows (snapshot_id, eligible, lead_id);

create index if not exists admission_communication_recipient_snapshot_rows_inst_lead_idx
  on public.admission_communication_recipient_snapshot_rows (institution_id, lead_id);

alter table public.admission_communication_recipient_snapshots enable row level security;
alter table public.admission_communication_recipient_snapshots force row level security;
alter table public.admission_communication_recipient_snapshot_rows enable row level security;
alter table public.admission_communication_recipient_snapshot_rows force row level security;

revoke all on table public.admission_communication_recipient_snapshots from public, anon;
revoke all on table public.admission_communication_recipient_snapshot_rows from public, anon;

drop policy if exists admission_communication_recipient_snapshots_select
  on public.admission_communication_recipient_snapshots;
create policy admission_communication_recipient_snapshots_select
  on public.admission_communication_recipient_snapshots
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_communication_recipient_snapshots_insert
  on public.admission_communication_recipient_snapshots;
create policy admission_communication_recipient_snapshots_insert
  on public.admission_communication_recipient_snapshots
  for insert
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_communication_recipient_snapshot_rows_select
  on public.admission_communication_recipient_snapshot_rows;
create policy admission_communication_recipient_snapshot_rows_select
  on public.admission_communication_recipient_snapshot_rows
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_communication_recipient_snapshot_rows_insert
  on public.admission_communication_recipient_snapshot_rows;
create policy admission_communication_recipient_snapshot_rows_insert
  on public.admission_communication_recipient_snapshot_rows
  for insert
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

grant select, insert on table public.admission_communication_recipient_snapshots to authenticated;
grant select, insert on table public.admission_communication_recipient_snapshot_rows to authenticated;

commit;
