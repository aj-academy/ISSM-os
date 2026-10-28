-- Admissions intake / New Lead: grant the minimum PostgREST privileges the
-- server-side createServiceRoleClient() path already expects.
--
-- Background:
--   service_role bypasses RLS but still needs table/function privileges.
--   Migrations historically revoked public/anon/authenticated access to
--   admissions_intake_resolve_and_create_lead and granted admission_leads DML
--   to the staff role only — without an explicit service_role grant. Projects
--   without legacy platform-wide defaults then return SQLSTATE 42501.
--
-- Scope (narrow):
--   - EXECUTE on admissions_intake_resolve_and_create_lead (exact 14-arg signature)
--   - SELECT, UPDATE on admission_leads (post-create patch + archived-dupe probe)
--   - SELECT on admission_lead_sources for resolveSourceByCodeOrId
--
-- Explicitly out of scope:
--   - INSERT on admission_leads (SECURITY DEFINER RPC performs inserts)
--   - anon / authenticated privilege changes
--   - RLS policy changes
--   - Altering the SECURITY DEFINER function body
--   - Lead-source catalogue seeding
--
-- Authorization note:
--   Granting EXECUTE to service_role does not add institution isolation inside
--   the RPC. The function trusts p_institution_id. Callers MUST authorize the
--   actor and resolve institution_id in application code before invoking the
--   service client (see createLead / intake workers). Never expose
--   SUPABASE_SECRET_KEY to the browser.
--
-- Idempotent: repeated GRANT is a no-op when privileges already exist.

grant execute on function public.admissions_intake_resolve_and_create_lead(
  uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz
) to service_role;

grant select, update on table public.admission_leads to service_role;

grant select on table public.admission_lead_sources to service_role;
