-- Allow temporary deactivation of published MET assessments without archiving.
-- INACTIVE assessments stay in the library, keep attempt history, and cannot
-- receive new assignments until activated (republished) again.

alter table public.admission_met_tests
  drop constraint if exists admission_met_tests_status_check;

alter table public.admission_met_tests
  add constraint admission_met_tests_status_check check (
    status in ('DRAFT', 'PUBLISHED', 'INACTIVE', 'ARCHIVED')
  );

comment on constraint admission_met_tests_status_check on public.admission_met_tests is
  'DRAFT editable; PUBLISHED assignable; INACTIVE hidden from Send MET but retained; ARCHIVED removed from default library.';
