-- Harden vendor acknowledgement lifecycle (additive).
-- Adds PROCESSING / retry metadata and batch_code without destructive rewrites.

-- ---------------------------------------------------------------------------
-- Acknowledgement status + retry columns
-- ---------------------------------------------------------------------------
alter table public.admission_vendor_acknowledgements
  drop constraint if exists admission_vendor_acknowledgements_status_check;

alter table public.admission_vendor_acknowledgements
  add constraint admission_vendor_acknowledgements_status_check check (
    status in ('QUEUED', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED')
  );

alter table public.admission_vendor_acknowledgements
  add column if not exists max_attempts integer not null default 5;

alter table public.admission_vendor_acknowledgements
  add column if not exists next_attempt_at timestamptz;

alter table public.admission_vendor_acknowledgements
  add column if not exists last_attempt_at timestamptz;

alter table public.admission_vendor_acknowledgements
  add column if not exists acknowledgement_type text not null default 'INDIVIDUAL';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_vendor_acknowledgements_type_check'
  ) then
    alter table public.admission_vendor_acknowledgements
      add constraint admission_vendor_acknowledgements_type_check check (
        acknowledgement_type in ('INDIVIDUAL', 'BATCH_SUMMARY', 'MACHINE')
      );
  end if;
end $$;

-- Queue claim index: due QUEUED rows
drop index if exists admission_vendor_acknowledgements_queue_idx;
create index if not exists admission_vendor_acknowledgements_queue_idx
  on public.admission_vendor_acknowledgements (status, next_attempt_at nulls first, created_at)
  where status in ('QUEUED', 'FAILED');

-- One email ack per intake event (channel EMAIL) — strengthens idempotency
create unique index if not exists admission_vendor_acknowledgements_event_email_uidx
  on public.admission_vendor_acknowledgements (institution_id, intake_event_id, channel)
  where intake_event_id is not null and channel = 'EMAIL';

-- One batch summary per batch
create unique index if not exists admission_vendor_acknowledgements_batch_summary_uidx
  on public.admission_vendor_acknowledgements (institution_id, batch_id, acknowledgement_type)
  where batch_id is not null and acknowledgement_type = 'BATCH_SUMMARY';

-- ---------------------------------------------------------------------------
-- Batch code for human-readable summaries
-- ---------------------------------------------------------------------------
alter table public.admission_integration_batches
  add column if not exists batch_code text;

alter table public.admission_integration_batches
  add column if not exists needs_review_count integer not null default 0;

create unique index if not exists admission_integration_batches_inst_code_uidx
  on public.admission_integration_batches (institution_id, lower(btrim(batch_code)))
  where batch_code is not null;

-- ---------------------------------------------------------------------------
-- Intake events: align ack status with PROCESSING
-- ---------------------------------------------------------------------------
alter table public.admission_integration_intake_events
  drop constraint if exists admission_integration_intake_events_ack_status_check;

alter table public.admission_integration_intake_events
  add constraint admission_integration_intake_events_ack_status_check check (
    acknowledgement_status is null
    or acknowledgement_status in ('PENDING', 'QUEUED', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED', 'NOT_REQUIRED')
  );

create index if not exists admission_integration_intake_events_ack_status_idx
  on public.admission_integration_intake_events (institution_id, acknowledgement_status)
  where acknowledgement_status is not null;

-- ---------------------------------------------------------------------------
-- Soft-deactivate vendors: revoke hard delete from authenticated
-- ---------------------------------------------------------------------------
drop policy if exists admission_vendors_delete on public.admission_vendors;
revoke delete on table public.admission_vendors from authenticated;
