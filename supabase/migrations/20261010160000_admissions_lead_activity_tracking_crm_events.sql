-- Lead activity tracking: expand CRM timeline event types for channel opens,
-- assignment/status visibility on the durable lead timeline.
-- Additive only. No duplicate activity tables.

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
          'LEAD_REASSIGNED'
        )
      );
  end if;
end $$;

-- Support first-contact queries by outcome (assignment index already exists).
create index if not exists admission_lead_calls_lead_outcome_called_idx
  on public.admission_lead_calls (lead_id, outcome, called_at desc);
