-- Admissions integration / communication secrets: grant the minimum PostgREST
-- privileges the server-side createServiceRoleClient() secret path expects.
--
-- Background:
--   Secret tables intentionally revoke public / anon / authenticated so browser
--   JWTs can never read ciphertext. service_role bypasses RLS but still needs
--   table privileges. Projects without legacy platform-wide defaults then return
--   SQLSTATE 42501 on upsertIntegrationSecrets / channel secret upserts
--   (Website API key generation).
--
-- Scope (narrow):
--   - SELECT, INSERT, UPDATE on admission_integration_secrets
--   - SELECT, INSERT, UPDATE on admission_communication_channel_secrets
--   (load + merge-before-upsert + optional legacy re-encrypt)
--
-- Explicitly out of scope:
--   - DELETE on either secrets table
--   - anon / authenticated / PUBLIC privilege changes
--   - RLS policy changes (tables stay force-RLS with no authenticated policies)
--   - Encryption key rotation or ciphertext rewrites
--
-- Authorization note:
--   Privileges alone do not authorize secret writes. Callers MUST
--   requireAdmissionsLeadOpsManager (or equivalent), verify institution-scoped
--   ownership via the authenticated client, then encrypt with
--   ADMISSIONS_SECRETS_ENCRYPTION_KEY before using the service client.
--   Never expose SUPABASE_SECRET_KEY to the browser.
--
-- Idempotent: repeated GRANT is a no-op when privileges already exist.

grant select, insert, update on table public.admission_integration_secrets to service_role;

grant select, insert, update on table public.admission_communication_channel_secrets to service_role;
