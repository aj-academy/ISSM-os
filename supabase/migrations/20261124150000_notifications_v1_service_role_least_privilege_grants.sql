-- ISSM College OS — Notifications V1 Consolidated Least-Privilege service_role Grants
-- Migration: 20261124150000_notifications_v1_service_role_least_privilege_grants.sql
--
-- Root cause:
--   Earlier migrations (20260912240000, 20261121140000_issm_notifications_v1.sql, and
--   historical Admissions table migrations) executed:
--     REVOKE ALL ON TABLE ... FROM public, anon, authenticated;
--   and re-granted privileges only to authenticated. Because PostgreSQL enforces
--   table-level GRANTs even for roles with BYPASSRLS, server-side background workers
--   and dispatchers using createServiceRoleClient() receive 42501 (permission denied).
--
-- Least-privilege design (production application code requirements only):
--   1. public.notification_events       -> SELECT, INSERT (idempotency lookup + event insert;
--                                          never updated or deleted by application service_role)
--   2. public.notifications             -> SELECT, INSERT (fan-out upsert ON CONFLICT DO NOTHING +
--                                          push-dispatcher state check; read_at updates run as
--                                          authenticated; expired purge runs via SECURITY DEFINER
--                                          public.purge_expired_notifications(integer))
--   3. public.notification_preferences  -> SELECT (dispatcher loadRecipientPreferences; user
--                                          preference writes run as authenticated under RLS)
--   4. public.push_subscriptions        -> SELECT, INSERT, UPDATE, DELETE (authenticated is
--                                          deliberately denied INSERT/UPDATE and cryptographic
--                                          key SELECT; server-side v1-inbox and push-dispatcher
--                                          manage endpoint dedupe, upsert, toggle, logout revoke,
--                                          and 404/410 disable via service_role)
--   5. public.push_deliveries           -> SELECT, INSERT, UPDATE (server-only queue; claiming
--                                          uses SECURITY DEFINER public.claim_push_deliveries(integer);
--                                          cascading cleanup uses FK ON DELETE CASCADE)
--   6. Admissions recipient & entity scope-resolution tables (read-only SELECT for service_role):
--      - public.admissions_staff_memberships
--      - public.user_module_roles
--      - public.admission_domain_events (outbox state mutations stay on SECURITY DEFINER RPCs)
--      - public.admission_lead_followups
--      - public.admission_assessment_attempts
--      - public.admission_offers
--
-- Out of scope (intentionally omitted):
--   - No UPDATE or DELETE on notification_events or notifications for service_role.
--   - No INSERT, UPDATE, or DELETE on notification_preferences for service_role.
--   - No DELETE on push_deliveries for service_role.
--   - No INSERT, UPDATE, or DELETE on any Admissions table for service_role.
--   - No grants to PUBLIC, anon, or authenticated.
--   - No changes to RLS, policies, triggers, functions, or existing data.
--
-- Idempotent: safe to re-run; repeated REVOKE/GRANT is a no-op.

-- 1. Notification tables
revoke all on table public.notification_events from public, anon;
revoke all on table public.notifications from public, anon;
revoke all on table public.notification_preferences from public, anon;
revoke all on table public.push_subscriptions from public, anon;
revoke all on table public.push_deliveries from public, anon;

grant select, insert on table public.notification_events to service_role;
grant select, insert on table public.notifications to service_role;
grant select on table public.notification_preferences to service_role;
grant select, insert, update, delete on table public.push_subscriptions to service_role;
grant select, insert, update on table public.push_deliveries to service_role;

-- 2. Admissions recipient & scope-resolution dependency tables (read-only)
revoke all on table public.admissions_staff_memberships from public, anon;
revoke all on table public.user_module_roles from public, anon;
revoke all on table public.admission_domain_events from public, anon;
revoke all on table public.admission_lead_followups from public, anon;
revoke all on table public.admission_assessment_attempts from public, anon;
revoke all on table public.admission_offers from public, anon;

grant select on table public.admissions_staff_memberships to service_role;
grant select on table public.user_module_roles to service_role;
grant select on table public.admission_domain_events to service_role;
grant select on table public.admission_lead_followups to service_role;
grant select on table public.admission_assessment_attempts to service_role;
grant select on table public.admission_offers to service_role;
