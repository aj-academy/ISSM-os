-- One-time secure URL / context overrides for communication jobs (MET links, meeting links).
-- Never grant anon/public. Values may contain short-lived secret URLs — staff SELECT only.

alter table public.admission_communication_jobs
  add column if not exists variable_overrides jsonb not null default '{}'::jsonb;

comment on column public.admission_communication_jobs.variable_overrides is
  'Allowlisted template variable overrides for this job only (e.g. assessment_url, meeting_link). May include short-lived secret URLs.';
