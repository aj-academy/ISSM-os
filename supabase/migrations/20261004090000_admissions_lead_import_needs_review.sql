-- College lead import: optional enrichment may need review without blocking Name+Mobile.
-- Additive / non-destructive. Existing VALID/DUPLICATE/INVALID rows unchanged.

alter table public.admission_lead_import_rows
  drop constraint if exists admission_lead_import_rows_status_check;

alter table public.admission_lead_import_rows
  add constraint admission_lead_import_rows_status_check check (
    status in ('VALID', 'DUPLICATE', 'NEEDS_REVIEW', 'INVALID', 'ACCEPTED', 'SKIPPED')
  );

comment on constraint admission_lead_import_rows_status_check on public.admission_lead_import_rows is
  'NEEDS_REVIEW = optional programme/offering/counsellor/source/email needs resolution; Name+Mobile already valid.';

-- Batch counters must include needs_review_rows so Name+Mobile-valid optional warnings
-- do not violate admission_lead_import_batches_counts_check.
alter table public.admission_lead_import_batches
  add column if not exists needs_review_rows integer not null default 0;

alter table public.admission_lead_import_batches
  drop constraint if exists admission_lead_import_batches_counts_check;

alter table public.admission_lead_import_batches
  add constraint admission_lead_import_batches_counts_check check (
    total_rows >= 0
    and valid_rows >= 0
    and duplicate_rows >= 0
    and invalid_rows >= 0
    and needs_review_rows >= 0
    and accepted_rows >= 0
    and valid_rows + duplicate_rows + invalid_rows + needs_review_rows = total_rows
  );
