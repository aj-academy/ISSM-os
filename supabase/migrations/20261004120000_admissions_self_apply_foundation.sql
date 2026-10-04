-- Admissions student self-application foundation:
-- invitation tokens (hash only), application started_at + application_channel,
-- domain event types for invite/start.

-- ---------------------------------------------------------------------------
-- 1. Application columns (non-destructive)
-- ---------------------------------------------------------------------------
alter table public.admission_applications
  add column if not exists started_at timestamptz;

alter table public.admission_applications
  add column if not exists application_channel text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_applications_channel_check'
  ) then
    alter table public.admission_applications
      add constraint admission_applications_channel_check
      check (
        application_channel is null
        or application_channel in ('WEBSITE', 'STUDENT_PORTAL', 'STAFF_ASSISTED')
      );
  end if;
end $$;

comment on column public.admission_applications.started_at is
  'First meaningful student/staff interaction on a DRAFT application. Not a status.';
comment on column public.admission_applications.application_channel is
  'How the application was started (independent of lead acquisition source).';

-- ---------------------------------------------------------------------------
-- 2. Invitation tokens (raw token never stored)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_application_invitations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid,
  applicant_id uuid,
  application_id uuid,
  admission_program_offering_id uuid,
  email text,
  token_hash text not null,
  status text not null default 'PENDING',
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_application_invitations_status_check check (
    status in ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')
  ),
  constraint admission_application_invitations_token_hash_uidx unique (token_hash),
  constraint admission_application_invitations_lead_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete set null,
  constraint admission_application_invitations_applicant_fkey
    foreign key (applicant_id, institution_id)
    references public.admission_applicants (id, institution_id)
    on delete set null,
  constraint admission_application_invitations_application_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete set null,
  constraint admission_application_invitations_offering_fkey
    foreign key (admission_program_offering_id, institution_id)
    references public.admission_program_offerings (id, institution_id)
    on delete set null
);

create index if not exists admission_application_invitations_inst_status_idx
  on public.admission_application_invitations (institution_id, status, expires_at);

create index if not exists admission_application_invitations_lead_idx
  on public.admission_application_invitations (lead_id)
  where lead_id is not null;

create trigger admission_application_invitations_set_updated_at
before update on public.admission_application_invitations
for each row execute function public.set_updated_at();

alter table public.admission_application_invitations enable row level security;
alter table public.admission_application_invitations force row level security;
revoke all on table public.admission_application_invitations from public, anon;

-- Staff ops can manage invitations; anon has no direct table access (server/RPC only).
create policy admission_application_invitations_select
  on public.admission_application_invitations for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_application_invitations_insert
  on public.admission_application_invitations for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

create policy admission_application_invitations_update
  on public.admission_application_invitations for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_applications_writer()
      or public.is_admissions_lead_ops_manager()
    )
  );

grant select, insert, update on table public.admission_application_invitations to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Domain event types (extend check if present)
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.admission_domain_events') is not null then
    alter table public.admission_domain_events
      drop constraint if exists admission_domain_events_type_check;
    -- Recreate with prior types + new ones (mirror domain-event-policy.ts).
    alter table public.admission_domain_events
      add constraint admission_domain_events_type_check check (
        event_type in (
          'LEAD_CREATED','LEAD_ASSIGNED','LEAD_REASSIGNED','LEAD_QUALIFIED','LEAD_CONVERTED',
          'APPLICATION_CREATED','APPLICATION_INVITED','APPLICATION_STARTED','APPLICATION_SUBMITTED',
          'DOCUMENT_UPLOADED','DOCUMENT_UNDER_REVIEW','DOCUMENT_VERIFIED','DOCUMENT_REJECTED','DOCUMENT_REUPLOAD_REQUIRED',
          'ELIGIBILITY_REVIEW_STARTED','ELIGIBILITY_DECIDED',
          'ASSESSMENT_SCHEDULED','ASSESSMENT_RESCHEDULED','ASSESSMENT_COMPLETED','ASSESSMENT_PASSED','ASSESSMENT_FAILED','ASSESSMENT_CANCELLED',
          'INTERVIEW_SCHEDULED','INTERVIEW_RESCHEDULED','INTERVIEW_STARTED','INTERVIEW_COMPLETED','INTERVIEW_CANCELLED','INTERVIEW_NO_SHOW',
          'SELECTION_RECORDED','SELECTION_SELECTED','SELECTION_WAITLISTED','SELECTION_REJECTED','SELECTION_HOLD',
          'OFFER_CREATED','OFFER_ISSUED','OFFER_REISSUED','OFFER_ACCEPTED','OFFER_DECLINED','OFFER_EXPIRED','OFFER_WITHDRAWN',
          'ADMISSION_CONFIRMED','ADMISSION_CANCELLED',
          'STUDENT_HANDOVER_STARTED','STUDENT_HANDOVER_COMPLETED','STUDENT_HANDOVER_NEEDS_REVIEW','STUDENT_HANDOVER_FAILED',
          'REMINDER_DUE'
        )
      );
  end if;
end $$;
