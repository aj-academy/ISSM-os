-- Manual email composer + auditable outbound ledger (review-only until applied).
-- Extends admissions communication jobs for custom content / CC-BCC redaction.
-- Service-role stores full recipient addresses; authenticated staff see redacted only.
-- Do NOT apply to Production or shared QA without change-control approval.

-- ---------------------------------------------------------------------------
-- 1. Job columns for custom manual / classified outbound
-- ---------------------------------------------------------------------------
alter table public.admission_communication_jobs
  add column if not exists custom_subject text,
  add column if not exists custom_body_text text,
  add column if not exists custom_body_html text,
  add column if not exists origin text,
  add column if not exists message_class text,
  add column if not exists cc_addresses_redacted text[] not null default '{}',
  add column if not exists bcc_addresses_redacted text[] not null default '{}';

-- Avoid DROP CONSTRAINT (ACCESS EXCLUSIVE) under concurrent communication-worker locks.
-- New columns are null/default-safe; add checks only when missing, then VALIDATE.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_origin_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_origin_check check (
        origin is null or origin in ('AUTOMATIC', 'MANUAL')
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_origin_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_message_class_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_message_class_check check (
        message_class is null or message_class in ('TRANSACTIONAL', 'PROMOTIONAL')
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_message_class_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_custom_subject_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_custom_subject_check check (
        custom_subject is null or char_length(custom_subject) <= 200
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_custom_subject_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_custom_body_text_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_custom_body_text_check check (
        custom_body_text is null or char_length(custom_body_text) <= 50000
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_custom_body_text_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_communication_jobs_custom_body_html_check'
  ) then
    alter table public.admission_communication_jobs
      add constraint admission_communication_jobs_custom_body_html_check check (
        custom_body_html is null or char_length(custom_body_html) <= 50000
      ) not valid;
    alter table public.admission_communication_jobs
      validate constraint admission_communication_jobs_custom_body_html_check;
  end if;
end $$;

comment on column public.admission_communication_jobs.custom_subject is
  'Staff-authored subject for MANUAL custom sends; never store auth secrets.';
comment on column public.admission_communication_jobs.origin is
  'AUTOMATIC = automation/reminder; MANUAL = explicit staff Send.';
comment on column public.admission_communication_jobs.message_class is
  'TRANSACTIONAL vs PROMOTIONAL. Promotional requires consent before send.';

-- ---------------------------------------------------------------------------
-- 2. Full recipient addresses (service role only — never grant to authenticated)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_communication_job_recipients (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  job_id uuid not null,
  kind text not null,
  address_normalized text not null,
  address_redacted text not null,
  created_at timestamptz not null default now(),
  constraint admission_communication_job_recipients_job_fkey
    foreign key (job_id, institution_id)
    references public.admission_communication_jobs (id, institution_id)
    on delete cascade,
  constraint admission_communication_job_recipients_kind_check check (
    kind in ('TO', 'CC', 'BCC')
  ),
  constraint admission_communication_job_recipients_address_check check (
    char_length(address_normalized) <= 254
  ),
  constraint admission_communication_job_recipients_uidx
    unique (job_id, kind, address_normalized)
);

create index if not exists admission_communication_job_recipients_job_idx
  on public.admission_communication_job_recipients (institution_id, job_id);

alter table public.admission_communication_job_recipients enable row level security;
alter table public.admission_communication_job_recipients force row level security;
revoke all on table public.admission_communication_job_recipients from public, anon, authenticated;

-- Authenticated may read redacted projection via jobs.cc_addresses_redacted only.
-- Full addresses remain service-role / security definer workers.

-- ---------------------------------------------------------------------------
-- 3. Drafts (creator + Lead Ops)
-- ---------------------------------------------------------------------------
create table if not exists public.institution_email_drafts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  module_code text not null default 'ADMISSIONS',
  created_by_user_id uuid not null,
  updated_by_user_id uuid not null,
  lead_id uuid,
  application_id uuid,
  student_user_id uuid,
  employer_id uuid,
  to_addresses text[] not null default '{}',
  cc_addresses text[] not null default '{}',
  bcc_addresses text[] not null default '{}',
  subject text not null default '',
  body_text text not null default '',
  body_html text,
  template_id uuid,
  attachment_meta jsonb not null default '[]'::jsonb,
  status text not null default 'OPEN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  discarded_at timestamptz,
  constraint institution_email_drafts_module_check check (
    module_code in ('ADMISSIONS', 'ACADEMICS', 'PLACEMENTS')
  ),
  constraint institution_email_drafts_status_check check (
    status in ('OPEN', 'DISCARDED', 'QUEUED')
  ),
  constraint institution_email_drafts_subject_check check (char_length(subject) <= 200),
  constraint institution_email_drafts_body_text_check check (char_length(body_text) <= 50000),
  constraint institution_email_drafts_body_html_check check (
    body_html is null or char_length(body_html) <= 50000
  )
);

create index if not exists institution_email_drafts_creator_idx
  on public.institution_email_drafts (institution_id, created_by_user_id, updated_at desc)
  where status = 'OPEN';

create trigger institution_email_drafts_set_updated_at
before update on public.institution_email_drafts
for each row execute function public.set_updated_at();

alter table public.institution_email_drafts enable row level security;
alter table public.institution_email_drafts force row level security;
revoke all on table public.institution_email_drafts from public, anon;
revoke all on table public.institution_email_drafts from authenticated;

create policy institution_email_drafts_select
  on public.institution_email_drafts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      created_by_user_id = auth.uid()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy institution_email_drafts_insert
  on public.institution_email_drafts for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and created_by_user_id = auth.uid()
  );

create policy institution_email_drafts_update
  on public.institution_email_drafts for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and created_by_user_id = auth.uid()
    and status = 'OPEN'
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and created_by_user_id = auth.uid()
  );

grant select, insert, update on table public.institution_email_drafts to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Attachment metadata (bytes live in Storage; no secret tokens here)
-- ---------------------------------------------------------------------------
create table if not exists public.institution_email_attachments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  draft_id uuid references public.institution_email_drafts (id) on delete cascade,
  job_id uuid,
  filename text not null,
  content_type text not null,
  size_bytes integer not null,
  storage_path text not null,
  created_by_user_id uuid not null,
  created_at timestamptz not null default now(),
  constraint institution_email_attachments_size_check check (
    size_bytes > 0 and size_bytes <= 5242880
  ),
  constraint institution_email_attachments_filename_check check (
    char_length(filename) between 1 and 200
  ),
  constraint institution_email_attachments_job_fkey
    foreign key (job_id, institution_id)
    references public.admission_communication_jobs (id, institution_id)
    on delete set null
);

create index if not exists institution_email_attachments_draft_idx
  on public.institution_email_attachments (institution_id, draft_id)
  where draft_id is not null;

alter table public.institution_email_attachments enable row level security;
alter table public.institution_email_attachments force row level security;
revoke all on table public.institution_email_attachments from public, anon;
revoke all on table public.institution_email_attachments from authenticated;

create policy institution_email_attachments_select
  on public.institution_email_attachments for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      created_by_user_id = auth.uid()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select on table public.institution_email_attachments to authenticated;
