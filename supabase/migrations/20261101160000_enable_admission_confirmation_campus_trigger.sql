-- ISSM College OS
-- Ensure destination-campus BEFORE INSERT trigger is enabled on confirmations.
-- Disabled triggers skip campus resolution, leaving campus_id NULL and blocking
-- Academics handover visibility (ACADEMICS_NOT_FOUND / campus-scoped reads).

alter table public.admission_confirmations
  enable trigger admission_confirmations_require_application_campus;

comment on trigger admission_confirmations_require_application_campus
  on public.admission_confirmations is
  'BEFORE INSERT: copy/resolve destination campus + snapshots. Must stay ENABLED.';
