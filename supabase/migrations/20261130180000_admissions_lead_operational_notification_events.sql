-- P0: Extend Notifications V1 event keys for duplicate-lead and import-summary alerts.
-- Additive / backwards-compatible. Does not alter recipient tables or RLS.

alter table public.notification_events
  drop constraint if exists notification_events_key_check;

alter table public.notification_events
  add constraint notification_events_key_check check (event_key in (
    -- Existing Academics keys
    'TIMETABLE_CREATED',
    'TIMETABLE_UPDATED',
    'TIMETABLE_CANCELLED',
    'TIMETABLE_RESCHEDULED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_UPDATED',
    'MARKS_PUBLISHED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    -- Admissions & Operations V1 keys
    'NEW_LEAD_RECEIVED',
    'LEAD_ASSIGNED',
    'LEAD_REASSIGNED',
    'FOLLOWUP_DUE',
    'FOLLOWUP_OVERDUE',
    'APPLICATION_SUBMITTED',
    'APPLICATION_STATUS_CHANGED',
    'INTERVIEW_SCHEDULED',
    'INTERVIEW_RESCHEDULED',
    'ASSESSMENT_PENDING',
    'ADMISSION_STATUS_CHANGED',
    'EMAIL_DELIVERY_FAILURE',
    'WHATSAPP_DELIVERY_FAILURE',
    'WEBSITE_INTEGRATION_FAILURE',
    'SYSTEM_WORKFLOW_FAILURE',
    -- Lead operational notifications (internal recipients only)
    'DUPLICATE_LEAD_DETECTED',
    'IMPORT_LEAD_SUMMARY'
  ));

comment on constraint notification_events_key_check on public.notification_events is
  'Includes DUPLICATE_LEAD_DETECTED and IMPORT_LEAD_SUMMARY for internal Admissions ops alerts.';
