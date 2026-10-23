-- Privileges the service-role client already uses for the public assessment
-- runner, submission acknowledgment, and the staff communication override read
-- on every admissions page.
--
-- service_role bypasses RLS, but it still needs table privileges. A database
-- that never received the platform default grants returns 42501 for those
-- calls. This does not grant anon or authenticated any new privilege, does not
-- disable RLS, and does not grant service_role access to the rest of the schema.

grant select, insert, update, delete on table
  public.admission_met_tests,
  public.admission_met_questions,
  public.admission_met_attempts,
  public.admission_met_attempt_answers
to service_role;

grant select, insert on table public.admission_met_monitoring_events to service_role;

grant select, insert, update on table
  public.admission_communication_templates,
  public.admission_communication_jobs,
  public.admission_communication_attempts
to service_role;

grant select on table
  public.admission_applicants,
  public.admission_applications,
  public.admission_staff_communication_overrides
to service_role;

grant execute on function public.admissions_consume_rate_limit(text, integer, integer)
  to service_role;
