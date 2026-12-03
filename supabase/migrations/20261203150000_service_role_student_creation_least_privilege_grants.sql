-- ISSM College OS — Least-privilege service_role grants for authorized student creation
-- Migration: 20261203150000_service_role_student_creation_least_privilege_grants.sql
--
-- Root cause:
--   Historical table migrations revoked ALL on student_profiles, campuses, and
--   user_campus_access from public, anon, authenticated and re-granted only to
--   authenticated. Because PostgreSQL enforces table-level GRANTs for service_role
--   even when BYPASSRLS is present, createServiceRoleClient() received SQLSTATE
--   42501 (permission denied) in QA during authorized student creation and campus
--   conflict verification.
--
-- Least-privilege scope:
--   - public.student_profiles   -> SELECT, INSERT only (no UPDATE, no DELETE)
--   - public.campuses           -> SELECT only
--   - public.user_campus_access -> SELECT only
--
-- Out of scope:
--   - No grants to PUBLIC, anon, or authenticated.
--   - No UPDATE or DELETE privileges granted.
--   - RLS remains enabled and forced; no policy, trigger, or data changes.
--
-- Idempotent: safe to re-run.

revoke all on table public.student_profiles from public, anon;
revoke all on table public.campuses from public, anon;
revoke all on table public.user_campus_access from public, anon;

grant select, insert on table public.student_profiles to service_role;
grant select on table public.campuses to service_role;
grant select on table public.user_campus_access to service_role;

-- Rollback (only if the pre-deployment ACL snapshot confirms these grants were absent):
--   revoke select, insert on table public.student_profiles from service_role;
--   revoke select on table public.campuses from service_role;
--   revoke select on table public.user_campus_access from service_role;
-- Roll back the application deployment first. Do not revoke pre-existing grants.
-- Capture relacl and RLS flags before deployment; restore that snapshot if different.
-- This migration does not make service_role subject to RLS: the server must enforce
-- actor authorization, institution, campus and data-class boundaries before use.
-- QA verification uses a transaction and ROLLBACK, including all synthetic records.
-- Production application requires separate owner authorization.
