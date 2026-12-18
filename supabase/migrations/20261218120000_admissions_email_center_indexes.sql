-- Additive indexes for Admissions Email Center overview counts and paginated history.
-- Keeps institution scoping and RLS intact while preventing full-table scans on
-- admission_communication_jobs for EMAIL channel queries.

create index if not exists admission_communication_jobs_email_inst_created_idx
  on public.admission_communication_jobs (institution_id, created_at desc)
  where channel = 'EMAIL';

create index if not exists admission_communication_jobs_email_inst_status_sent_idx
  on public.admission_communication_jobs (institution_id, status, sent_at desc)
  where channel = 'EMAIL' and sent_at is not null;

create index if not exists admission_communication_jobs_email_inst_status_created_idx
  on public.admission_communication_jobs (institution_id, status, created_at desc)
  where channel = 'EMAIL';
