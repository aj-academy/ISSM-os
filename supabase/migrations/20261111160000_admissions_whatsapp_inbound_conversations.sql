-- WhatsApp inbound conversations (W3).
-- Additive only: conversations, messages, webhook event ledger, CRM event types.
-- Does not enable live sending. Does not rewrite historical jobs.

-- ---------------------------------------------------------------------------
-- 1. Expand CRM timeline types for inbound WhatsApp visibility
-- ---------------------------------------------------------------------------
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
          'WHATSAPP_INBOUND_RECEIVED',
          'WHATSAPP_OPT_OUT',
          'NOTE_ADDED',
          'STATUS_CHANGED',
          'LEAD_ASSIGNED',
          'LEAD_REASSIGNED'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Conversations
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid,
  wa_id text,
  mobile_e164 text not null,
  status text not null default 'OPEN',
  assigned_counsellor_user_id uuid references public.users (id) on delete set null,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  service_window_expires_at timestamptz,
  match_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_whatsapp_conversations_status_check check (
    status in ('OPEN', 'UNMATCHED', 'AMBIGUOUS', 'CLOSED', 'OPTED_OUT')
  ),
  constraint admission_whatsapp_conversations_mobile_e164_check check (
    mobile_e164 ~ '^[1-9][0-9]{7,14}$'
  ),
  constraint admission_whatsapp_conversations_wa_id_len check (
    wa_id is null or char_length(wa_id) <= 128
  ),
  constraint admission_whatsapp_conversations_match_reason_len check (
    match_reason is null or char_length(match_reason) <= 120
  ),
  constraint admission_whatsapp_conversations_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete set null,
  constraint admission_whatsapp_conversations_inst_mobile_uidx
    unique (institution_id, mobile_e164),
  constraint admission_whatsapp_conversations_id_inst_uidx
    unique (id, institution_id)
);

create index if not exists admission_whatsapp_conversations_inst_status_idx
  on public.admission_whatsapp_conversations (institution_id, status, updated_at desc);

create index if not exists admission_whatsapp_conversations_inst_lead_idx
  on public.admission_whatsapp_conversations (institution_id, lead_id)
  where lead_id is not null;

create index if not exists admission_whatsapp_conversations_window_idx
  on public.admission_whatsapp_conversations (institution_id, service_window_expires_at)
  where service_window_expires_at is not null;

create trigger admission_whatsapp_conversations_set_updated_at
before update on public.admission_whatsapp_conversations
for each row execute function public.set_updated_at();

alter table public.admission_whatsapp_conversations enable row level security;
alter table public.admission_whatsapp_conversations force row level security;
revoke all on table public.admission_whatsapp_conversations from public, anon;
revoke all on table public.admission_whatsapp_conversations from authenticated;

create policy admission_whatsapp_conversations_select
  on public.admission_whatsapp_conversations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

-- Staff may update assignment/status notes; ingestion is service_role only.
create policy admission_whatsapp_conversations_update
  on public.admission_whatsapp_conversations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_writer()
    )
  );

grant select, update on table public.admission_whatsapp_conversations to authenticated;
grant select, insert, update on table public.admission_whatsapp_conversations to service_role;

comment on table public.admission_whatsapp_conversations is
  'Institution-scoped WhatsApp conversations. Unmatched/ambiguous numbers stay reviewable; CS window opens only on inbound student messages.';

-- ---------------------------------------------------------------------------
-- 3. Messages
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  conversation_id uuid not null,
  lead_id uuid,
  direction text not null,
  message_type text not null default 'UNKNOWN',
  body_text text,
  media_kind text,
  media_id text,
  media_mime_type text,
  media_sha256 text,
  media_filename text,
  provider_message_id text,
  outbound_job_id uuid,
  delivery_status text,
  provider_timestamp timestamptz,
  raw_type text,
  created_at timestamptz not null default now(),
  constraint admission_whatsapp_messages_direction_check check (
    direction in ('INBOUND', 'OUTBOUND')
  ),
  constraint admission_whatsapp_messages_type_check check (
    message_type in (
      'TEXT',
      'IMAGE',
      'DOCUMENT',
      'AUDIO',
      'VIDEO',
      'BUTTON',
      'LIST',
      'TEMPLATE',
      'UNKNOWN'
    )
  ),
  constraint admission_whatsapp_messages_delivery_status_check check (
    delivery_status is null
    or delivery_status in ('RECEIVED', 'SENT', 'DELIVERED', 'READ', 'FAILED')
  ),
  constraint admission_whatsapp_messages_body_len check (
    body_text is null or char_length(body_text) <= 4096
  ),
  constraint admission_whatsapp_messages_media_id_len check (
    media_id is null or char_length(media_id) <= 256
  ),
  constraint admission_whatsapp_messages_media_mime_len check (
    media_mime_type is null or char_length(media_mime_type) <= 120
  ),
  constraint admission_whatsapp_messages_media_filename_len check (
    media_filename is null or char_length(media_filename) <= 240
  ),
  constraint admission_whatsapp_messages_provider_message_id_len check (
    provider_message_id is null or char_length(provider_message_id) <= 256
  ),
  constraint admission_whatsapp_messages_raw_type_len check (
    raw_type is null or char_length(raw_type) <= 80
  ),
  constraint admission_whatsapp_messages_conversation_fkey
    foreign key (conversation_id, institution_id)
    references public.admission_whatsapp_conversations (id, institution_id)
    on delete cascade,
  constraint admission_whatsapp_messages_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete set null,
  constraint admission_whatsapp_messages_job_fkey
    foreign key (outbound_job_id, institution_id)
    references public.admission_communication_jobs (id, institution_id)
    on delete set null
);

-- Unique provider message id per institution (when Meta supplies one).
create unique index if not exists admission_whatsapp_messages_inst_provider_uidx
  on public.admission_whatsapp_messages (institution_id, provider_message_id)
  where provider_message_id is not null;

create index if not exists admission_whatsapp_messages_conversation_created_idx
  on public.admission_whatsapp_messages (conversation_id, created_at desc);

create index if not exists admission_whatsapp_messages_inst_lead_idx
  on public.admission_whatsapp_messages (institution_id, lead_id, created_at desc)
  where lead_id is not null;

alter table public.admission_whatsapp_messages enable row level security;
alter table public.admission_whatsapp_messages force row level security;
revoke all on table public.admission_whatsapp_messages from public, anon;
revoke all on table public.admission_whatsapp_messages from authenticated;

create policy admission_whatsapp_messages_select
  on public.admission_whatsapp_messages for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

grant select on table public.admission_whatsapp_messages to authenticated;
grant select, insert, update on table public.admission_whatsapp_messages to service_role;

comment on table public.admission_whatsapp_messages is
  'Durable WhatsApp messages. Media stores Meta media_id/metadata only — no binary blobs or secret URLs.';

-- ---------------------------------------------------------------------------
-- 4. Webhook event ledger (idempotency + recovery)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_key text not null,
  phone_number_id text,
  payload_sha256 text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  process_status text not null default 'PENDING',
  error_summary text,
  inbound_count integer not null default 0,
  status_count integer not null default 0,
  constraint admission_whatsapp_webhook_events_status_check check (
    process_status in ('PENDING', 'PROCESSED', 'FAILED', 'IGNORED')
  ),
  constraint admission_whatsapp_webhook_events_event_key_len check (
    char_length(event_key) between 8 and 128
  ),
  constraint admission_whatsapp_webhook_events_payload_sha_len check (
    char_length(payload_sha256) = 64
  ),
  constraint admission_whatsapp_webhook_events_error_len check (
    error_summary is null or char_length(error_summary) <= 500
  ),
  constraint admission_whatsapp_webhook_events_counts_check check (
    inbound_count >= 0 and status_count >= 0
  ),
  constraint admission_whatsapp_webhook_events_inst_key_uidx
    unique (institution_id, event_key)
);

create index if not exists admission_whatsapp_webhook_events_pending_idx
  on public.admission_whatsapp_webhook_events (institution_id, process_status, received_at)
  where process_status in ('PENDING', 'FAILED');

alter table public.admission_whatsapp_webhook_events enable row level security;
alter table public.admission_whatsapp_webhook_events force row level security;
revoke all on table public.admission_whatsapp_webhook_events from public, anon, authenticated;
grant select, insert, update on table public.admission_whatsapp_webhook_events to service_role;

comment on table public.admission_whatsapp_webhook_events is
  'Service-role webhook ledger. Stores payload hash only — never full signed bodies with secrets.';

-- ---------------------------------------------------------------------------
-- 5. Cancel no-response follow-up WhatsApp jobs for a lead (service-role)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_cancel_whatsapp_no_response_jobs(
  p_institution_id uuid,
  p_lead_id uuid,
  p_reason text default 'INBOUND_REPLY'
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_reason text := left(coalesce(nullif(trim(p_reason), ''), 'INBOUND_REPLY'), 120);
begin
  if p_institution_id is null or p_lead_id is null then
    raise exception 'INSTITUTION_AND_LEAD_REQUIRED';
  end if;

  -- Cancel pending REMINDER WhatsApp jobs (generic no-response follow-ups).
  update public.admission_communication_jobs
  set
    status = 'CANCELLED',
    claim_token = null,
    next_attempt_at = null,
    last_error_category = v_reason,
    last_error_message = left('Cancelled after inbound WhatsApp reply: ' || v_reason, 500),
    updated_at = now()
  where institution_id = p_institution_id
    and lead_id = p_lead_id
    and channel = 'WHATSAPP'
    and status = 'PENDING'
    and trigger_source = 'REMINDER';

  get diagnostics v_count = row_count;

  -- Cancel pending FOLLOW_UP communication reminders for the same lead.
  update public.admission_communication_reminders
  set
    status = 'CANCELLED',
    cancelled_reason = v_reason,
    updated_at = now()
  where institution_id = p_institution_id
    and lead_id = p_lead_id
    and status = 'PENDING'
    and anchor_type = 'FOLLOW_UP';

  return v_count;
end;
$$;

revoke all on function public.admissions_cancel_whatsapp_no_response_jobs(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admissions_cancel_whatsapp_no_response_jobs(uuid, uuid, text)
  to service_role;

comment on function public.admissions_cancel_whatsapp_no_response_jobs(uuid, uuid, text) is
  'Service-role only. Cancels pending REMINDER WhatsApp jobs + FOLLOW_UP reminders after inbound reply. Does not cancel MANUAL/DIAGNOSTIC/transactional automation.';
