-- ISSM College OS — Restore service_role SELECT on data_scopes & data_scope_memberships
-- Migration: 20261124120000_data_scopes_service_role_select.sql
--
-- Root cause:
--   20261116210000_data_scopes.sql revoked DML from public/anon/authenticated and
--   granted SELECT only to authenticated. Because table privileges on Supabase
--   are enforced even for RLS-bypassing roles, PostgREST calls through
--   createServiceRoleClient() (e.g., Notifications V1 resolveNotificationScopeAndRecipients,
--   service-scope helpers, and communications delivery-scope checks) receive
--   42501 (permission denied for table data_scopes / data_scope_memberships).
--
-- Scope (strictly additive, read-only for service_role):
--   - Re-assert REVOKE ALL from PUBLIC and anon on public.data_scopes and
--     public.data_scope_memberships.
--   - GRANT SELECT on public.data_scopes to service_role.
--   - GRANT SELECT on public.data_scope_memberships to service_role.
--
-- Out of scope:
--   - No INSERT, UPDATE, or DELETE privileges granted to service_role.
--   - No privileges granted to anon or PUBLIC.
--   - No modifications to RLS (ENABLE + FORCE RLS remain intact), policies,
--     triggers, functions, or existing scope/membership rows.
--
-- Idempotent: safe to re-run; repeated REVOKE/GRANT is a no-op.

revoke all on table public.data_scopes from public, anon;
revoke all on table public.data_scope_memberships from public, anon;

grant select on table public.data_scopes to service_role;
grant select on table public.data_scope_memberships to service_role;
