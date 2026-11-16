-- WhatsApp operations monitoring (W6).
-- Additive only. Does not enable live WhatsApp. Does not seed secrets.
-- Stores redacted webhook envelopes for safe staff replay of previously verified events.

-- ---------------------------------------------------------------------------
-- 1. Webhook ledger: sanitized envelope for verified-event replay
-- ---------------------------------------------------------------------------
alter table public.admission_whatsapp_webhook_events
  add column if not exists sanitized_envelope jsonb;

alter table public.admission_whatsapp_webhook_events
  add column if not exists replay_count integer not null default 0;

alter table public.admission_whatsapp_webhook_events
  add column if not exists last_replayed_at timestamptz;

alter table public.admission_whatsapp_webhook_events
  add column if not exists acknowledged_at timestamptz;

alter table public.admission_whatsapp_webhook_events
  add column if not exists acknowledged_by uuid references public.users (id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_whatsapp_webhook_events_replay_count_check'
  ) then
    alter table public.admission_whatsapp_webhook_events
      add constraint admission_whatsapp_webhook_events_replay_count_check
      check (replay_count >= 0 and replay_count <= 50);
  end if;
end $$;

comment on column public.admission_whatsapp_webhook_events.sanitized_envelope is
  'Redacted Meta webhook JSON persisted after signature verification. Bodies stripped. Used for staff replay only.';

-- Lead Ops may read webhook ops metadata (never secrets). Writes remain service_role.
grant select on table public.admission_whatsapp_webhook_events to authenticated;

drop policy if exists admission_whatsapp_webhook_events_select on public.admission_whatsapp_webhook_events;
create policy admission_whatsapp_webhook_events_select
  on public.admission_whatsapp_webhook_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

-- ---------------------------------------------------------------------------
-- 2. In-app operational alerts (no email/WhatsApp send implied)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_ops_alerts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  alert_key text not null,
  severity text not null default 'WARNING',
  title text not null,
  summary text not null,
  metric_value integer,
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.users (id) on delete set null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_whatsapp_ops_alerts_severity_check check (
    severity in ('INFO', 'WARNING', 'CRITICAL')
  ),
  constraint admission_whatsapp_ops_alerts_key_len check (
    char_length(alert_key) between 3 and 120
  ),
  constraint admission_whatsapp_ops_alerts_title_len check (
    char_length(title) between 3 and 200
  ),
  constraint admission_whatsapp_ops_alerts_summary_len check (
    char_length(summary) between 3 and 500
  ),
  constraint admission_whatsapp_ops_alerts_inst_key_uidx
    unique (institution_id, alert_key)
);

create index if not exists admission_whatsapp_ops_alerts_open_idx
  on public.admission_whatsapp_ops_alerts (institution_id, severity, last_seen_at desc)
  where acknowledged_at is null;

create trigger admission_whatsapp_ops_alerts_set_updated_at
before update on public.admission_whatsapp_ops_alerts
for each row execute function public.set_updated_at();

alter table public.admission_whatsapp_ops_alerts enable row level security;
alter table public.admission_whatsapp_ops_alerts force row level security;
revoke all on table public.admission_whatsapp_ops_alerts from public, anon;
revoke all on table public.admission_whatsapp_ops_alerts from authenticated;

create policy admission_whatsapp_ops_alerts_select
  on public.admission_whatsapp_ops_alerts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_whatsapp_ops_alerts_update
  on public.admission_whatsapp_ops_alerts for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, update on table public.admission_whatsapp_ops_alerts to authenticated;
grant select, insert, update, delete on table public.admission_whatsapp_ops_alerts to service_role;

comment on table public.admission_whatsapp_ops_alerts is
  'Institution-scoped WhatsApp ops alerts for Lead Ops. No credentials or student message bodies.';
