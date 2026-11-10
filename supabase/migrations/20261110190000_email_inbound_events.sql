-- Inbound email event ledger (prepared locally; do NOT apply remotely without QA approval).
-- Stores association/quarantine metadata only — never message bodies or attachment bytes.
-- CRM timeline types expanded for authorized staff conversation history after association.

create table if not exists public.email_inbound_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions (id) on delete restrict,
  provider text not null default 'resend',
  provider_message_id text not null,
  from_email text,
  to_email text,
  subject text,
  in_reply_to text,
  association_status text not null,
  quarantine_reason text,
  record_type text,
  record_id uuid,
  match_reason text,
  has_attachments boolean not null default false,
  attachment_count integer not null default 0,
  created_at timestamptz not null default now(),
  constraint email_inbound_events_status_check check (
    association_status in ('ASSOCIATED', 'QUARANTINED', 'DUPLICATE')
  ),
  constraint email_inbound_events_provider_msg_unique unique (provider, provider_message_id)
);

create index if not exists email_inbound_events_institution_created_idx
  on public.email_inbound_events (institution_id, created_at desc);

alter table public.email_inbound_events enable row level security;
alter table public.email_inbound_events force row level security;

revoke all on table public.email_inbound_events from public, anon, authenticated;
grant select on table public.email_inbound_events to authenticated;

-- Institution-scoped read for authenticated staff (service role bypasses RLS for workers).
create policy email_inbound_events_select_institution
on public.email_inbound_events
for select
to authenticated
using (
  institution_id is not null
  and institution_id = public.current_app_user_institution_id()
);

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
          'INTEGRATION_DUPLICATE',
          'PHONE_ACTION_OPENED',
          'EMAIL_COMPOSE_OPENED',
          'WHATSAPP_OPENED',
          'NOTE_ADDED',
          'STATUS_CHANGED',
          'LEAD_ASSIGNED',
          'LEAD_REASSIGNED',
          'INBOUND_EMAIL_RECEIVED',
          'INBOUND_EMAIL_QUARANTINED'
        )
      );
  end if;
end $$;

comment on table public.email_inbound_events is
  'Inbound email association ledger. Bodies/attachments never stored. Apply only after QA approval.';
