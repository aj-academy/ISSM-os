-- Public partner/website intake resolves programme mappings via
-- createServiceRoleClient(). Tables were granted to authenticated only, so
-- service_role SELECT returned 42501 and callers could treat the miss as an
-- unknown programme.
--
-- Scope (narrow):
--   - SELECT on public.admission_integration_programme_mappings for service_role
--
-- Out of scope:
--   - INSERT / UPDATE / DELETE for service_role
--   - admission_integration_field_mappings (Hub uses authenticated; intake
--     does not SELECT field mappings on the service-role path)
--   - RLS / policy changes (FORCE RLS retained; service_role bypasses RLS but
--     intake queries must still filter institution_id + integration_id)
--
-- Idempotent: repeated GRANT is a no-op when the privilege already exists.

grant select on table public.admission_integration_programme_mappings to service_role;
