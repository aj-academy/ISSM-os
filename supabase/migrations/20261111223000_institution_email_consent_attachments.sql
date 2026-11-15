-- Email consent preferences + attachment storage hardening (review-only).
-- Do NOT apply to Production or shared QA without change-control approval.
-- Complements 20261111220000_institution_email_manual_composer.sql.

-- ---------------------------------------------------------------------------
-- 1. Consent / preference ledger
-- ---------------------------------------------------------------------------
create table if not exists public.institution_email_consents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  channel text not null default 'EMAIL',
  purpose text not null,
  status text not null,
  source text not null,
  email_normalized text,
  lead_id uuid,
  application_id uuid,
  student_user_id uuid,
  employer_id uuid,
  granted_at timestamptz,
  revoked_at timestamptz,
  evidence_ref text,
  captured_by_user_id uuid,
  audit_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint institution_email_consents_channel_check check (channel in ('EMAIL')),
  constraint institution_email_consents_purpose_check check (
    purpose in ('TRANSACTIONAL', 'MARKETING', 'ALL')
  ),
  constraint institution_email_consents_status_check check (
    status in ('GRANTED', 'REVOKED', 'EXPIRED')
  ),
  constraint institution_email_consents_source_check check (
    source in ('WEB_FORM', 'STAFF_CAPTURE', 'IMPORT', 'PREFERENCE_CENTER', 'SYSTEM')
  ),
  constraint institution_email_consents_email_check check (
    email_normalized is null or char_length(email_normalized) <= 254
  ),
  constraint institution_email_consents_evidence_check check (
    evidence_ref is null or char_length(evidence_ref) <= 500
  ),
  constraint institution_email_consents_subject_check check (
    email_normalized is not null
    or lead_id is not null
    or application_id is not null
    or student_user_id is not null
    or employer_id is not null
  )
);

create index if not exists institution_email_consents_lookup_idx
  on public.institution_email_consents (institution_id, email_normalized, purpose, status, updated_at desc);

create index if not exists institution_email_consents_lead_idx
  on public.institution_email_consents (institution_id, lead_id)
  where lead_id is not null;

create trigger institution_email_consents_set_updated_at
before update on public.institution_email_consents
for each row execute function public.set_updated_at();

alter table public.institution_email_consents enable row level security;
alter table public.institution_email_consents force row level security;
revoke all on table public.institution_email_consents from public, anon;
revoke all on table public.institution_email_consents from authenticated;

create policy institution_email_consents_select
  on public.institution_email_consents for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_lead_ops_manager()
      or captured_by_user_id = auth.uid()
    )
  );

grant select on table public.institution_email_consents to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Job module + consent snapshot columns
-- ---------------------------------------------------------------------------
alter table public.admission_communication_jobs
  add column if not exists module_code text,
  add column if not exists consent_status_snapshot text,
  add column if not exists student_user_id uuid,
  add column if not exists employer_id uuid;

-- Avoid DROP CONSTRAINT under concurrent jobs-table locks (Production timeout).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_module_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_module_check check (
        module_code is null or module_code in ('ADMISSIONS', 'ACADEMICS', 'PLACEMENTS')
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_module_check;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Attachment quarantine / scan status
-- ---------------------------------------------------------------------------
alter table public.institution_email_attachments
  add column if not exists scan_status text not null default 'PENDING',
  add column if not exists scan_detail text,
  add column if not exists quarantined_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'institution_email_attachments_scan_check'
  ) then
    alter table public.institution_email_attachments
      add constraint institution_email_attachments_scan_check check (
        scan_status in ('PENDING', 'CLEAN', 'QUARANTINED', 'REJECTED')
      ) not valid;
    alter table public.institution_email_attachments
      validate constraint institution_email_attachments_scan_check;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Private storage bucket (policies for authenticated institution paths)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'institution-email-attachments',
  'institution-email-attachments',
  false,
  5242880,
  array[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Path convention: {institution_id}/{draft_or_job_id}/{filename}
drop policy if exists institution_email_attachments_storage_select on storage.objects;
create policy institution_email_attachments_storage_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'institution-email-attachments'
    and (storage.foldername(name))[1] = public.current_app_user_institution_id()::text
  );

drop policy if exists institution_email_attachments_storage_insert on storage.objects;
create policy institution_email_attachments_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'institution-email-attachments'
    and (storage.foldername(name))[1] = public.current_app_user_institution_id()::text
  );

-- No public update/delete for authenticated — service role / owner workflows only.
