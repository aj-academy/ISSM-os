-- ISSM College OS — Least-privilege service_role SELECT grants for awarding university
-- resolution during website application intake.
-- Migration: 20261208161500_service_role_awarding_universities_select_grants.sql
--
-- Root cause:
--   20261010120000_admissions_awarding_universities.sql revoked ALL from public/anon
--   and granted privileges only to authenticated. PostgreSQL enforces table-level
--   GRANTs for service_role even when BYPASSRLS is present, causing SQLSTATE 42501
--   when createServiceRoleClient() resolves optional awarding universities
--   (Alagappa / Malaysia) for website paid applications.
--
-- Least-privilege scope:
--   - SELECT only to service_role on public.admission_awarding_universities
--     and public.admission_program_offering_universities.
--   - No INSERT/UPDATE/DELETE grants; no PUBLIC/anon grants; no RLS or data changes.
--
-- Idempotent: repeated REVOKE/GRANT is a no-op when privileges already match.

revoke all on table public.admission_awarding_universities from public, anon;
revoke all on table public.admission_program_offering_universities from public, anon;

grant select on table public.admission_awarding_universities to service_role;
grant select on table public.admission_program_offering_universities to service_role;
