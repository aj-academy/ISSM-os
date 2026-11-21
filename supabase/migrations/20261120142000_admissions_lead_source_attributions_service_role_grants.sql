-- Public intake (Website / partners / Collegedunia) records source attribution via
-- createServiceRoleClient(). The attribution table was granted to authenticated
-- only, so service_role INSERT/SELECT/UPDATE returned 42501. Intake caught the
-- failure and logged "Intake source attribution skipped", leaving
-- admission_leads.primary_source_id NULL even when admission_leads.source was set.
--
-- The DUPLICATE intake path also inserts admission_lead_duplicate_submissions via
-- service_role (same authenticated-only grant gap). Staff resolve/update of inbox
-- rows stays on the authenticated client — do not grant service_role UPDATE there.
--
-- Scope (narrow):
--   - SELECT, INSERT, UPDATE on public.admission_lead_source_attributions for service_role
--     (SELECT: existing/primary lookup; INSERT: new row; UPDATE: re-touch last_seen)
--   - SELECT, INSERT on public.admission_lead_duplicate_submissions for service_role
--     (INSERT: inbox row; SELECT: required for insert().select('id') return shape)
--
-- Out of scope:
--   - DELETE for service_role
--   - UPDATE on admission_lead_duplicate_submissions for service_role
--   - RLS / policy changes (FORCE RLS retained; service_role bypasses RLS but
--     intake still filters by institution_id + lead_id)
--   - admission_lead_sources grants (SELECT already usable for resolve)
--   - Backfill of existing NULL primary_source_id rows (separate ops task)
--
-- Idempotent: repeated GRANT is a no-op when the privilege already exists.

grant select, insert, update on table public.admission_lead_source_attributions to service_role;
grant select, insert on table public.admission_lead_duplicate_submissions to service_role;
