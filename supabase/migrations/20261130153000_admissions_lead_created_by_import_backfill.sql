-- P0: Recover original staff uploader on historical import-created leads.
-- Idempotent / non-destructive:
--   - Only updates rows where admission_leads.created_by IS NULL
--   - Only when an import attribution links to a batch with uploaded_by
--   - Does NOT invent names, overwrite existing attribution, or change assigned_to
--   - Does NOT bump updated_at (preserve activity semantics)
--   - Safe to re-run; subsequent runs affect 0 rows once filled

-- ---------------------------------------------------------------------------
-- Optional supporting index for contributor filters (created_by lookups).
-- Partial: only rows with a known creator — avoids indexing NULL-heavy historical set.
-- ---------------------------------------------------------------------------
create index if not exists admission_leads_inst_created_by_created_idx
  on public.admission_leads (institution_id, created_by, created_at desc)
  where created_by is not null and deleted_at is null;

comment on index public.admission_leads_inst_created_by_created_idx is
  'Lead Desk / export filter by Added-Uploaded By without scanning all leads.';

-- ---------------------------------------------------------------------------
-- Backfill created_by from import batch uploader (batched via single UPDATE).
-- Prefer primary attribution batch when multiple import attributions exist.
-- ---------------------------------------------------------------------------
with import_uploader as (
  select distinct on (a.lead_id)
    a.lead_id,
    a.institution_id,
    b.uploaded_by
  from public.admission_lead_source_attributions a
  join public.admission_lead_import_batches b
    on b.id = a.import_batch_id
   and b.institution_id = a.institution_id
  where a.import_batch_id is not null
    and b.uploaded_by is not null
  order by a.lead_id, a.is_primary desc, a.first_seen_at asc
)
update public.admission_leads l
set created_by = iu.uploaded_by
from import_uploader iu
where l.id = iu.lead_id
  and l.institution_id = iu.institution_id
  and l.created_by is null
  and l.deleted_at is null;

-- ---------------------------------------------------------------------------
-- Secondary recovery: LEAD_IMPORTED assignment events with import_batch_id
-- when attribution rows lack import_batch_id but the event links a batch.
-- Still only fills NULL created_by; never overwrites.
-- ---------------------------------------------------------------------------
with event_uploader as (
  select distinct on (e.lead_id)
    e.lead_id,
    e.institution_id,
    b.uploaded_by
  from public.admission_lead_assignment_events e
  join public.admission_lead_import_batches b
    on b.id = e.import_batch_id
   and b.institution_id = e.institution_id
  where e.event_type = 'LEAD_IMPORTED'
    and e.import_batch_id is not null
    and b.uploaded_by is not null
  order by e.lead_id, e.performed_at asc
)
update public.admission_leads l
set created_by = eu.uploaded_by
from event_uploader eu
where l.id = eu.lead_id
  and l.institution_id = eu.institution_id
  and l.created_by is null
  and l.deleted_at is null;

-- ---------------------------------------------------------------------------
-- Tertiary recovery: accepted import rows → batch.uploaded_by
-- Covers leads created by import when attribution/event batch links were sparse.
-- ---------------------------------------------------------------------------
with row_uploader as (
  select distinct on (r.created_lead_id)
    r.created_lead_id as lead_id,
    r.institution_id,
    b.uploaded_by
  from public.admission_lead_import_rows r
  join public.admission_lead_import_batches b
    on b.id = r.batch_id
   and b.institution_id = r.institution_id
  where r.status = 'ACCEPTED'
    and r.created_lead_id is not null
    and b.uploaded_by is not null
  order by r.created_lead_id, r.row_number asc
)
update public.admission_leads l
set created_by = ru.uploaded_by
from row_uploader ru
where l.id = ru.lead_id
  and l.institution_id = ru.institution_id
  and l.created_by is null
  and l.deleted_at is null;
