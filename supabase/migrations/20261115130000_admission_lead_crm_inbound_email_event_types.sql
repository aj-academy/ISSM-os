-- Email #321 follow-up: expand admission_lead_crm_events.event_type for inbound email
-- timeline rows. Split from 20261110190000 after Production DROP CONSTRAINT timed out
-- under concurrent locks on admission_lead_crm_events.
-- Additive only. Uses NOT VALID then VALIDATE to shorten exclusive-lock window.

set local lock_timeout = '45s';
set local statement_timeout = '90s';

do $$
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'admission_lead_crm_events'
  ) then
    return;
  end if;

  if exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'admission_lead_crm_events'
      and c.conname = 'admission_lead_crm_events_type_check'
      and pg_get_constraintdef(c.oid) like '%INBOUND_EMAIL_RECEIVED%'
  ) then
    return;
  end if;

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
    ) not valid;

  alter table public.admission_lead_crm_events
    validate constraint admission_lead_crm_events_type_check;
end $$;
