-- Additive, owner-approval-gated migration extending Academics notification keys:
-- Adds: DOCUMENT_SUBMITTED, MARKS_LOCKED, MARKS_CORRECTION_REQUESTED,
--       MARKS_CORRECTION_DECIDED, STUDENT_ENROLLED.
-- Preserves ALL 18 Admissions/System keys and all 19 existing Academics keys.
-- Does NOT modify or reapply 20261216180000 (already live under 20261216151850).
-- NOTE: Do NOT apply to Production without explicit Project Owner approval.

begin;

alter table public.notification_events
  drop constraint if exists notification_events_key_check;

alter table public.notification_events
  add constraint notification_events_key_check check (event_key in (
    'TIMETABLE_CREATED',
    'TIMETABLE_UPDATED',
    'TIMETABLE_CANCELLED',
    'TIMETABLE_RESCHEDULED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_UPDATED',
    'MARKS_PUBLISHED',
    'MARKS_SUBMITTED',
    'MARKS_LOCKED',
    'MARKS_CORRECTION_REQUESTED',
    'MARKS_CORRECTION_DECIDED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_SUBMITTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'STUDENT_ENROLLED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    'ATTENDANCE_CORRECTION_REQUESTED',
    'ATTENDANCE_CORRECTION_DECIDED',
    'TEACHING_MATERIAL_PUBLISHED',
    'SUBJECT_FACULTY_ASSIGNED',
    'CLASS_TEACHER_ASSIGNED',
    'MENTOR_ASSIGNED',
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
    'DUPLICATE_LEAD_DETECTED',
    'IMPORT_LEAD_SUMMARY',
    'LEAD_DELETED'
  ));

commit;
