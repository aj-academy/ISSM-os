-- Website CRM #324 — CONTRACT phase after expand + Production app deploy.
--
-- Prerequisite:
--   20261112160000_admissions_intake_assignment_crm_timeline_rpcs.sql (EXPAND)
--   created admissions_resolve_intake_assignee / admissions_record_intake_crm_event
--   and intentionally preserved service_role EXECUTE on
--   admissions_next_round_robin_assignee_intake for deploy-window compatibility
--   with Production main (pre-#324).
--
-- This migration:
--   Revokes service_role (and re-asserts PUBLIC/anon/authenticated lockdown) on
--   admissions_next_round_robin_assignee_intake so PostgREST cannot expose a
--   caller-supplied eligible-id list. Round-robin remains callable only via
--   SECURITY DEFINER owner path inside admissions_resolve_intake_assignee.
--
-- Apply only after:
--   1) #324 Production deploy is healthy
--   2) Intake assignment uses admissions_resolve_intake_assignee
--   3) Rollback-to-previous-app is no longer required for round-robin RPC
--
-- Idempotent: repeated REVOKE is a no-op when privileges are already absent.
-- Does not drop functions, change RLS, or touch table grants.

begin;

revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])
  from public, anon, authenticated, service_role;

comment on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[]) is
  'Intake round-robin helper. Callable only via SECURITY DEFINER owner path after Website CRM #324 contract; not exposed to service_role/anon/authenticated.';

commit;
