-- ISSM College OS — Least-privilege service_role grants for faculty provisioning
-- and programme-offering intake lookups.
-- Migration: 20261130184500_service_role_faculty_profiles_and_offerings_grants.sql
--
-- Root cause:
--   Historical table migrations revoked ALL from public/anon/authenticated and
--   re-granted privileges only to authenticated. PostgreSQL still enforces
--   table-level GRANTs for service_role even when BYPASSRLS is present, so
--   createServiceRoleClient() receives SQLSTATE 42501 on:
--     - public.faculty_profiles (staff invite ensureFacultyProfile SELECT/INSERT)
--     - public.admission_program_offerings (application intake OPEN-offering check)
--
-- Least-privilege scope (application code requirements only):
--   1. public.faculty_profiles
--        SELECT, INSERT, UPDATE — Academics Admin-authorized staff invite /
--        reconcile after Auth provisioning (ensureFacultyProfile / hasFacultyProfile).
--        No DELETE.
--   2. public.admission_program_offerings
--        SELECT only — server intake verifies offering id + OPEN status before
--        creating applications. No INSERT/UPDATE/DELETE.
--
-- Explicitly out of scope:
--   - No grants to PUBLIC, anon, or authenticated (authenticated already holds
--     the staff-facing privileges from the original table migrations).
--   - No RLS disable, policy changes, triggers, or data mutations.
--   - No privileged database functions.
--
-- Authorization note:
--   These grants do not replace application authorization. Callers MUST run
--   requireAcademicAdmin / admissions writer checks and resolve institution_id
--   in application code before using createServiceRoleClient(). Never expose
--   SUPABASE_SECRET_KEY to the browser.
--
-- Idempotent: repeated REVOKE/GRANT is a no-op when privileges already match.

revoke all on table public.faculty_profiles from public, anon;
revoke all on table public.admission_program_offerings from public, anon;

grant select, insert, update on table public.faculty_profiles to service_role;
grant select on table public.admission_program_offerings to service_role;
