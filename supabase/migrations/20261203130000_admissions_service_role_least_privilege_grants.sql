-- ISSM College OS — Least-privilege service_role grants for Admissions tables
-- Migration: 20261203130000_admissions_service_role_least_privilege_grants.sql
--
-- Root cause:
--   Historical Admissions migrations revoked ALL on these tables from
--   public, anon, authenticated and re-granted only to authenticated. Because
--   PostgreSQL enforces table-level GRANTs for service_role even with BYPASSRLS,
--   server-side queries using createServiceRoleClient() received SQLSTATE 42501
--   (permission denied) in QA on:
--     - public.admission_crm_tasks (Command Center stock KPI counts)
--     - public.admission_eligibility_reviews (Command Center stock KPI counts)
--     - public.admission_application_documents (Command Center KPIs, platform storage,
--       document recovery preview, and public form upload linking)
--     - public.admission_lead_calls (service-role audit/reporting parity)
--
-- Least-privilege scope:
--   - public.admission_crm_tasks            -> SELECT only
--   - public.admission_eligibility_reviews    -> SELECT only
--   - public.admission_application_documents  -> SELECT, INSERT, UPDATE
--   - public.admission_lead_calls             -> SELECT only
--
-- Out of scope:
--   - No grants to PUBLIC, anon, or authenticated.
--   - No DELETE privileges granted.
--   - RLS remains enabled and forced; no policy, trigger, or data changes.
--
-- Idempotent: safe to re-run.

revoke all on table public.admission_crm_tasks from public, anon;
revoke all on table public.admission_eligibility_reviews from public, anon;
revoke all on table public.admission_application_documents from public, anon;
revoke all on table public.admission_lead_calls from public, anon;

grant select on table public.admission_crm_tasks to service_role;
grant select on table public.admission_eligibility_reviews to service_role;
grant select, insert, update on table public.admission_application_documents to service_role;
grant select on table public.admission_lead_calls to service_role;
