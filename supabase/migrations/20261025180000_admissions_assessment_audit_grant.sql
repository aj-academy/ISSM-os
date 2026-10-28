-- The assessment runner writes its audit row through the service-role client.
-- service_role bypasses RLS, but a database without the platform default
-- grants still returns 42501 on insert. Evaluation history in
-- admission_met_evaluation_events is written by the security-definer function
-- and is unaffected. This grant is insert-only. It does not grant anon or
-- authenticated, and it does not allow service_role to update or delete audit rows.

grant insert on table public.audit_logs to service_role;
