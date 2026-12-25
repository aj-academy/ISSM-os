-- Admissions WhatsApp campaign headers for CRM bulk template sends.
-- Additive only. Dispatch stays on admission_communication_jobs and Meta Cloud API.
-- Do not apply to Production without explicit approval.
-- live_enabled remains an institution kill switch and is not changed here.

begin;

create table if not exists public.admission_whatsapp_campaigns (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  created_by_user_id uuid not null,
  name text not null,
  template_id uuid not null,
  snapshot_id uuid,
  status text not null default 'DRAFT',
  scheduled_for timestamptz,
  enqueue_offset integer not null default 0,
  selected_count integer not null default 0,
  eligible_count integer not null default 0,
  queued_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_whatsapp_campaigns_status_check
    check (status in ('DRAFT', 'QUEUING', 'SCHEDULED', 'SENDING', 'PAUSED', 'CANCELLED', 'COMPLETED')),
  constraint admission_whatsapp_campaigns_name_check
    check (char_length(btrim(name)) between 1 and 120),
  constraint admission_whatsapp_campaigns_counts_check
    check (
      enqueue_offset >= 0
      and selected_count >= 0
      and eligible_count >= 0
      and queued_count >= 0
    )
);

create index if not exists admission_whatsapp_campaigns_inst_created_idx
  on public.admission_whatsapp_campaigns (institution_id, created_at desc);

create index if not exists admission_whatsapp_campaigns_status_idx
  on public.admission_whatsapp_campaigns (status, updated_at)
  where status in ('QUEUING', 'SENDING', 'SCHEDULED');

alter table public.admission_whatsapp_campaigns enable row level security;
alter table public.admission_whatsapp_campaigns force row level security;

revoke all on table public.admission_whatsapp_campaigns from public, anon;

drop policy if exists admission_whatsapp_campaigns_select on public.admission_whatsapp_campaigns;
create policy admission_whatsapp_campaigns_select
  on public.admission_whatsapp_campaigns
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_whatsapp_campaigns_insert on public.admission_whatsapp_campaigns;
create policy admission_whatsapp_campaigns_insert
  on public.admission_whatsapp_campaigns
  for insert
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_whatsapp_campaigns_update on public.admission_whatsapp_campaigns;
create policy admission_whatsapp_campaigns_update
  on public.admission_whatsapp_campaigns
  for update
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

grant select, insert, update on table public.admission_whatsapp_campaigns to authenticated;

commit;
