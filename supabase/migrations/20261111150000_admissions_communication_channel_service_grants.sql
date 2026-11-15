-- WhatsApp / communications channel service-role grants (QA 42501 repair).
--
-- service_role bypasses RLS but still needs table privileges. The earlier
-- admissions assessment service grants migration covered templates/jobs/attempts
-- only. Channel config + encrypted secrets were left without service_role GRANTs,
-- which returns PostgreSQL 42501 on QA for worker/webhook secret loads.
--
-- Scope:
--   - service_role only
--   - no anon / authenticated privilege changes
--   - no RLS disable; FORCE RLS remains as previously defined
--   - does not grant access to student PII tables beyond these channel objects
--
-- Runtime evidence (channels.ts / whatsapp webhook):
--   - admission_communication_channels: service-role SELECT
--   - admission_communication_channel_secrets: service-role SELECT + UPSERT
--     (INSERT/UPDATE). No DELETE path in current application code.

grant select on table public.admission_communication_channels to service_role;

grant select, insert, update on table public.admission_communication_channel_secrets
  to service_role;

comment on table public.admission_communication_channels is
  'Per-institution communication channel config. Authenticated Lead Ops manage rows; service_role may SELECT for workers/webhooks.';

comment on table public.admission_communication_channel_secrets is
  'Encrypted channel secrets (service-role read/write only). Staff JWTs have no table privilege.';
