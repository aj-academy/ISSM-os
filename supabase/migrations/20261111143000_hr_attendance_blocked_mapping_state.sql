-- Add BLOCKED_MAPPING validation state for vendor daily summaries.
-- Company/campus mapping must be approved before committed import.
-- Do not apply to shared QA or Production without separate authorization.

begin;

alter table public.hr_attendance_daily_summaries
  drop constraint if exists hr_attendance_daily_summaries_validation_state_check;

alter table public.hr_attendance_daily_summaries
  add constraint hr_attendance_daily_summaries_validation_state_check
  check (
    validation_state in (
      'ACCEPTED',
      'DUPLICATE',
      'UNMATCHED',
      'INVALID',
      'NEEDS_REVIEW',
      'BLOCKED_MAPPING'
    )
  );

commit;
