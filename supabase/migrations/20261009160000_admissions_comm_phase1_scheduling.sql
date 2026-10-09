-- ISSM College OS
-- Phase 1 communications: counselling/fee scheduling anchors + domain events.
-- Forward-only. Preserves RLS / FORCE RLS / institution isolation / existing rows.

-- ---------------------------------------------------------------------------
-- 1. Counsellor discussion scheduling
-- ---------------------------------------------------------------------------
alter table public.admission_counsellor_discussions
  add column if not exists scheduled_at timestamptz,
  add column if not exists meeting_mode text,
  add column if not exists meeting_link text,
  add column if not exists meeting_venue text;

alter table public.admission_counsellor_discussions
  drop constraint if exists admission_counsellor_discussions_status_check;

alter table public.admission_counsellor_discussions
  add constraint admission_counsellor_discussions_status_check check (
    status in ('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED')
  );

alter table public.admission_counsellor_discussions
  drop constraint if exists admission_counsellor_discussions_completed_consistency_check;

alter table public.admission_counsellor_discussions
  add constraint admission_counsellor_discussions_completed_consistency_check check (
    (
      status = 'DRAFT'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'SCHEDULED'
      and scheduled_at is not null
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'CANCELLED'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'COMPLETED'
      and discussed_by is not null
      and discussed_at is not null
      and length(btrim(coalesce(recommendation, ''))) > 0
    )
  );

alter table public.admission_counsellor_discussions
  drop constraint if exists admission_counsellor_discussions_meeting_mode_check;

alter table public.admission_counsellor_discussions
  add constraint admission_counsellor_discussions_meeting_mode_check check (
    meeting_mode is null
    or meeting_mode in ('ONLINE', 'IN_PERSON', 'PHONE')
  );

create index if not exists admission_counsellor_discussions_scheduled_idx
  on public.admission_counsellor_discussions (institution_id, status, scheduled_at)
  where status = 'SCHEDULED' and scheduled_at is not null;

-- ---------------------------------------------------------------------------
-- 2. Fee discussion scheduling
-- ---------------------------------------------------------------------------
alter table public.admission_fee_discussions
  add column if not exists scheduled_at timestamptz,
  add column if not exists meeting_mode text,
  add column if not exists meeting_link text,
  add column if not exists meeting_venue text;

alter table public.admission_fee_discussions
  drop constraint if exists admission_fee_discussions_status_check;

alter table public.admission_fee_discussions
  add constraint admission_fee_discussions_status_check check (
    status in ('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED')
  );

alter table public.admission_fee_discussions
  drop constraint if exists admission_fee_discussions_completed_consistency_check;

alter table public.admission_fee_discussions
  drop constraint if exists admission_fee_discussions_lifecycle_check;

alter table public.admission_fee_discussions
  add constraint admission_fee_discussions_lifecycle_check check (
    (
      status = 'DRAFT'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'SCHEDULED'
      and scheduled_at is not null
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'CANCELLED'
      and discussed_by is null
      and discussed_at is null
    )
    or (
      status = 'COMPLETED'
      and discussed_by is not null
      and discussed_at is not null
      and agreed_amount is not null
    )
  );

alter table public.admission_fee_discussions
  drop constraint if exists admission_fee_discussions_meeting_mode_check;

alter table public.admission_fee_discussions
  add constraint admission_fee_discussions_meeting_mode_check check (
    meeting_mode is null
    or meeting_mode in ('ONLINE', 'IN_PERSON', 'PHONE')
  );

create index if not exists admission_fee_discussions_scheduled_idx
  on public.admission_fee_discussions (institution_id, status, scheduled_at)
  where status = 'SCHEDULED' and scheduled_at is not null;

-- ---------------------------------------------------------------------------
-- 3. Domain event types (counselling / fee / documents required)
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.admission_domain_events') is not null then
    alter table public.admission_domain_events
      drop constraint if exists admission_domain_events_type_check;
    alter table public.admission_domain_events
      add constraint admission_domain_events_type_check check (
        event_type in (
          'LEAD_CREATED','LEAD_ASSIGNED','LEAD_REASSIGNED','LEAD_QUALIFIED','LEAD_CONVERTED',
          'APPLICATION_CREATED','APPLICATION_INVITED','APPLICATION_STARTED','APPLICATION_SUBMITTED',
          'APPLICATION_DOCUMENTS_REQUIRED',
          'DOCUMENT_UPLOADED','DOCUMENT_UNDER_REVIEW','DOCUMENT_VERIFIED','DOCUMENT_REJECTED','DOCUMENT_REUPLOAD_REQUIRED',
          'ELIGIBILITY_REVIEW_STARTED','ELIGIBILITY_DECIDED',
          'ASSESSMENT_SCHEDULED','ASSESSMENT_RESCHEDULED','ASSESSMENT_COMPLETED','ASSESSMENT_PASSED','ASSESSMENT_FAILED','ASSESSMENT_CANCELLED',
          'INTERVIEW_SCHEDULED','INTERVIEW_RESCHEDULED','INTERVIEW_STARTED','INTERVIEW_COMPLETED','INTERVIEW_CANCELLED','INTERVIEW_NO_SHOW',
          'COUNSELLOR_DISCUSSION_SCHEDULED','COUNSELLOR_DISCUSSION_RESCHEDULED',
          'FEE_DISCUSSION_SCHEDULED','FEE_DISCUSSION_RESCHEDULED',
          'SELECTION_RECORDED','SELECTION_SELECTED','SELECTION_WAITLISTED','SELECTION_REJECTED','SELECTION_HOLD',
          'OFFER_CREATED','OFFER_ISSUED','OFFER_REISSUED','OFFER_ACCEPTED','OFFER_DECLINED','OFFER_EXPIRED','OFFER_WITHDRAWN',
          'ADMISSION_CONFIRMED','ADMISSION_CANCELLED',
          'STUDENT_HANDOVER_STARTED','STUDENT_HANDOVER_COMPLETED','STUDENT_HANDOVER_NEEDS_REVIEW','STUDENT_HANDOVER_FAILED',
          'REMINDER_DUE'
        )
      );
  end if;
end $$;

do $$
begin
  if to_regclass('public.admission_domain_events') is not null then
    alter table public.admission_domain_events
      drop constraint if exists admission_domain_events_aggregate_check;
    alter table public.admission_domain_events
      add constraint admission_domain_events_aggregate_check check (
        aggregate_type in (
          'ADMISSION_LEAD',
          'ADMISSION_APPLICATION',
          'ADMISSION_DOCUMENT',
          'ADMISSION_ELIGIBILITY',
          'ADMISSION_ASSESSMENT',
          'ADMISSION_INTERVIEW',
          'ADMISSION_COUNSELLOR_DISCUSSION',
          'ADMISSION_FEE_DISCUSSION',
          'ADMISSION_SELECTION',
          'ADMISSION_OFFER',
          'ADMISSION_CONFIRMATION',
          'ADMISSION_HANDOVER',
          'ADMISSION_REMINDER'
        )
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Reminder anchor kinds
-- ---------------------------------------------------------------------------
alter table public.admission_communication_reminders
  drop constraint if exists admission_communication_reminders_anchor_type_check;

alter table public.admission_communication_reminders
  add constraint admission_communication_reminders_anchor_type_check check (
    anchor_type is null
    or anchor_type in (
      'FOLLOW_UP',
      'ASSESSMENT',
      'INTERVIEW',
      'OFFER_EXPIRY',
      'COUNSELLING',
      'FEE_DISCUSSION'
    )
  );
