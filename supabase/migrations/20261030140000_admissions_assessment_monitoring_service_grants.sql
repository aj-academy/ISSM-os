-- service_role bypasses RLS but still needs table privileges for monitoring
-- evidence writes (same pattern as 20261025170000). Idempotent for environments
-- that already applied 20261030120000 / 20261030130000 before those files
-- included the grants inline.

grant select, insert, update, delete on table public.admission_assessment_monitoring_grants
  to service_role;

grant select, insert, update, delete on table public.admission_met_monitoring_snapshots
  to service_role;

grant select, insert, update, delete on table public.admission_met_monitoring_access_audit
  to service_role;

grant select, insert, update, delete on table public.admission_met_monitoring_cleanup_runs
  to service_role;
