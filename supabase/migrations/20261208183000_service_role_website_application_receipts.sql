-- PR #412: durable website application payment/intake receipt storage.
-- Applied to QA on 2026-12-08; Production already has equivalent privileges.
-- Retains existing RLS, scopes, policies and anonymous access restrictions.
grant select, insert, update
  on table public.admission_application_intake_receipts
  to service_role;
