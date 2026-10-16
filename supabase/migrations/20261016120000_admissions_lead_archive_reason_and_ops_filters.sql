-- Admissions lead archive reason + operational soft-delete hygiene.
-- Soft-delete remains on admission_leads.deleted_at / deleted_by (canonical model).
-- Do not invent a competing archive-timestamp column.

alter table public.admission_leads
  add column if not exists deletion_reason text;

alter table public.admission_deleted_leads
  add column if not exists deletion_reason text;

comment on column public.admission_leads.deletion_reason is
  'Optional staff reason when soft-deleting (archiving) a lead from Command Desk.';

comment on column public.admission_deleted_leads.deletion_reason is
  'Optional staff reason captured at archive time for Super Admin trash review.';

-- Active CRM queues already use the partial index from 20261004140000.
-- Add a supporting index for deleted-lead operational joins when present.
create index if not exists admission_leads_institution_deleted_at_idx
  on public.admission_leads (institution_id, deleted_at)
  where deleted_at is not null;
