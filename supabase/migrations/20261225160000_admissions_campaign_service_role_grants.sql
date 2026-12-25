-- Campaign service-role grants (42501 repair).
--
-- service_role bypasses RLS but still needs table privileges. The snapshot and
-- email campaign tables granted authenticated Lead Ops access only. Queueing
-- reads campaign headers and snapshot rows, then updates campaign progress,
-- through the service role.
--
-- Scope:
--   - service_role only
--   - no anon / authenticated privilege changes
--   - no RLS disable; FORCE RLS remains as previously defined
--   - minimum runtime privileges only
--
-- Runtime evidence:
--   - admission_email_campaigns: service-role SELECT + UPDATE
--   - admission_communication_recipient_snapshot_rows: service-role SELECT
-- Snapshot headers are written and revalidated with the authenticated client.

grant select, update on table public.admission_email_campaigns to service_role;

grant select on table public.admission_communication_recipient_snapshot_rows to service_role;
