-- WhatsApp counsellor inbox foundation (W4).
-- Additive only: inbox preview/unread, staff sender, assignment audit,
-- nullable template_id for session replies. Does not enable live sending.

-- ---------------------------------------------------------------------------
-- 1. CRM timeline types for inbox assignment / linking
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
          'WHATSAPP_ASSIGNED',
          'WHATSAPP_REASSIGNED',
          'WHATSAPP_UNASSIGNED',
          'WHATSAPP_LEAD_LINKED',
          'WHATSAPP_STATUS_CHANGED',
          'NOTE_ADDED',
          'STATUS_CHANGED',
          'LEAD_ASSIGNED',
          'LEAD_REASSIGNED'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Conversation inbox columns
-- ---------------------------------------------------------------------------
alter table public.admission_whatsapp_conversations
  add column if not exists last_message_preview text,
  add column if not exists last_message_at timestamptz,
  add column if not exists last_message_direction text,
  add column if not exists staff_last_read_at timestamptz,
  add column if not exists unread_inbound_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_whatsapp_conversations_last_dir_check'
  ) then
    alter table public.admission_whatsapp_conversations
      add constraint admission_whatsapp_conversations_last_dir_check check (
        last_message_direction is null
        or last_message_direction in ('INBOUND', 'OUTBOUND')
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_whatsapp_conversations_preview_len'
  ) then
    alter table public.admission_whatsapp_conversations
      add constraint admission_whatsapp_conversations_preview_len check (
        last_message_preview is null or char_length(last_message_preview) <= 280
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_whatsapp_conversations_unread_check'
  ) then
    alter table public.admission_whatsapp_conversations
      add constraint admission_whatsapp_conversations_unread_check check (
        unread_inbound_count >= 0
      );
  end if;
end $$;

create index if not exists admission_whatsapp_conversations_inbox_idx
  on public.admission_whatsapp_conversations (
    institution_id,
    status,
    assigned_counsellor_user_id,
    last_message_at desc nulls last
  );

create index if not exists admission_whatsapp_conversations_unread_idx
  on public.admission_whatsapp_conversations (institution_id, unread_inbound_count)
  where unread_inbound_count > 0;

-- ---------------------------------------------------------------------------
-- 3. Message staff attribution
-- ---------------------------------------------------------------------------
alter table public.admission_whatsapp_messages
  add column if not exists sent_by_user_id uuid references public.users (id) on delete set null;

create index if not exists admission_whatsapp_messages_sent_by_idx
  on public.admission_whatsapp_messages (institution_id, sent_by_user_id, created_at desc)
  where sent_by_user_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Assignment / link audit ledger
-- ---------------------------------------------------------------------------
create table if not exists public.admission_whatsapp_assignment_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  conversation_id uuid not null,
  event_type text not null,
  from_counsellor_user_id uuid references public.users (id) on delete set null,
  to_counsellor_user_id uuid references public.users (id) on delete set null,
  from_lead_id uuid,
  to_lead_id uuid,
  from_status text,
  to_status text,
  notes text,
  performed_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint admission_whatsapp_assignment_events_type_check check (
    event_type in (
      'ASSIGNED',
      'REASSIGNED',
      'UNASSIGNED',
      'LEAD_LINKED',
      'STATUS_CHANGED'
    )
  ),
  constraint admission_whatsapp_assignment_events_notes_len check (
    notes is null or char_length(notes) <= 500
  ),
  constraint admission_whatsapp_assignment_events_conversation_fkey
    foreign key (conversation_id, institution_id)
    references public.admission_whatsapp_conversations (id, institution_id)
    on delete cascade
);

create index if not exists admission_whatsapp_assignment_events_conv_idx
  on public.admission_whatsapp_assignment_events (conversation_id, created_at desc);

create index if not exists admission_whatsapp_assignment_events_inst_idx
  on public.admission_whatsapp_assignment_events (institution_id, created_at desc);

alter table public.admission_whatsapp_assignment_events enable row level security;
alter table public.admission_whatsapp_assignment_events force row level security;
revoke all on table public.admission_whatsapp_assignment_events from public, anon;
revoke all on table public.admission_whatsapp_assignment_events from authenticated;

create policy admission_whatsapp_assignment_events_select
  on public.admission_whatsapp_assignment_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or public.is_admissions_leads_reader()
    )
  );

grant select on table public.admission_whatsapp_assignment_events to authenticated;
grant select, insert on table public.admission_whatsapp_assignment_events to service_role;

comment on table public.admission_whatsapp_assignment_events is
  'Immutable WhatsApp conversation assignment / lead-link audit. Staff SELECT only; writes via service_role.';

-- ---------------------------------------------------------------------------
-- 5. Allow session-reply jobs without a Meta template
-- ---------------------------------------------------------------------------
alter table public.admission_communication_jobs
  alter column template_id drop not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_template_or_session_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_template_or_session_check check (
        template_id is not null
        or (
          channel = 'WHATSAPP'
          and coalesce(variable_overrides ? '__wa_session_body__', false)
        )
        or (
          channel = 'WHATSAPP'
          and coalesce(variable_overrides ? '__wa_session_media_link__', false)
        )
      );
  end if;
end $$;

comment on column public.admission_communication_jobs.template_id is
  'Nullable for WhatsApp session replies (body/media in variable_overrides). Required for template sends.';

-- ---------------------------------------------------------------------------
-- 6. Keep conversation preview / unread in sync on message insert
-- ---------------------------------------------------------------------------
create or replace function public.admissions_whatsapp_touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_preview text;
begin
  v_preview := left(
    coalesce(
      nullif(trim(new.body_text), ''),
      case
        when new.message_type = 'IMAGE' then '[Image]'
        when new.message_type = 'DOCUMENT' then '[Document]'
        when new.message_type = 'AUDIO' then '[Audio]'
        when new.message_type = 'VIDEO' then '[Video]'
        when new.message_type = 'BUTTON' then '[Button reply]'
        when new.message_type = 'LIST' then '[List reply]'
        when new.message_type = 'TEMPLATE' then '[Template]'
        else '[Message]'
      end
    ),
    280
  );

  update public.admission_whatsapp_conversations
  set
    last_message_preview = v_preview,
    last_message_at = coalesce(new.provider_timestamp, new.created_at),
    last_message_direction = new.direction,
    last_inbound_at = case
      when new.direction = 'INBOUND' then coalesce(new.provider_timestamp, new.created_at)
      else last_inbound_at
    end,
    last_outbound_at = case
      when new.direction = 'OUTBOUND' then coalesce(new.provider_timestamp, new.created_at)
      else last_outbound_at
    end,
    unread_inbound_count = case
      when new.direction = 'INBOUND' then unread_inbound_count + 1
      else unread_inbound_count
    end,
    updated_at = now()
  where id = new.conversation_id
    and institution_id = new.institution_id;

  return new;
end;
$$;

drop trigger if exists admission_whatsapp_messages_touch_conversation
  on public.admission_whatsapp_messages;
create trigger admission_whatsapp_messages_touch_conversation
after insert on public.admission_whatsapp_messages
for each row execute function public.admissions_whatsapp_touch_conversation_on_message();

revoke all on function public.admissions_whatsapp_touch_conversation_on_message()
  from public, anon, authenticated;
