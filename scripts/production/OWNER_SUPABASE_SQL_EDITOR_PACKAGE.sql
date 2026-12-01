-- =============================================================================
-- OWNER-RUN Production package (READ ONLY unless a later section says otherwise)
-- Project: ulfpefapjpglqrqbmgxp  |  App: https://one.issm.in
--
-- Run in Supabase SQL Editor while connected to Production.
-- Do NOT paste database passwords into chat. Do NOT flip execute GUCs here.
-- =============================================================================

\set ON_ERROR_STOP on

-- A) Identity + server version (backup client major discovery)
SELECT current_database() AS database,
       current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       now() AT TIME ZONE 'UTC' AS inventoried_at_utc;

-- B) Migration ledger — do not reapply rows already SUCCESS
SELECT version, name, inserted_at
FROM supabase_migrations.schema_migrations
WHERE version LIKE '20261201%'
ORDER BY version;

-- Expected #388 / #381 ordering when not yet applied:
--   20261201043000  dashboard lead count RPC (#381)
--   20261201120000  Admin-only unassigned visibility (#388)
--   20261201121000  set-based bulk import (#388)
--   20261201122000  bulk import P0 hardening (#388)

-- C) Operational table counts
-- Paste and run the full body of scripts/production/admissions-reset-inventory-readonly.sql
-- in this same Production SQL Editor session (Supabase SQL Editor does not support \i).

-- D) Exact deletion manifest preview (DRY — uses reset script estimate path)
-- Run admissions-operational-reset.sql with:
--   SET app.expected_supabase_ref = 'ulfpefapjpglqrqbmgxp';
--   SET app.confirm_admissions_reset = 'ulfpefapjpglqrqbmgxp';
--   SET app.admissions_reset_execute = 'false';
-- Review deleted_estimate. Do NOT set execute=true without final approval.

-- E) Protected data (must remain)
SELECT 'auth.users' AS protected, count(*)::bigint AS n FROM auth.users
UNION ALL SELECT 'public.users', count(*) FROM public.users
UNION ALL SELECT 'admissions_staff_memberships', count(*) FROM public.admissions_staff_memberships
UNION ALL SELECT 'institutions', count(*) FROM public.institutions
UNION ALL SELECT 'programmes', count(*) FROM public.programmes
ORDER BY 1;

-- F) Institution-scoped lead footprint (plan reset per institution if needed)
SELECT i.id AS institution_id,
       i.short_name,
       count(l.*) FILTER (WHERE l.deleted_at IS NULL) AS active_leads,
       count(l.*) FILTER (WHERE l.deleted_at IS NULL AND l.assigned_to_user_id IS NULL) AS unassigned_active
FROM public.institutions i
LEFT JOIN public.admission_leads l ON l.institution_id = i.id
GROUP BY i.id, i.short_name
ORDER BY active_leads DESC;

-- G) Backup / PITR checklist (manual Supabase Dashboard confirmation)
-- 1. Dashboard → Project Settings → Database → confirm PITR / backups enabled
-- 2. Note latest backup timestamp and retention window
-- 3. Confirm pg major matches local pg_dump/pg_restore client before any restore drill
-- 4. Record snapshot id in ADMISSIONS_RESET_DEPENDENCY_MANIFEST.md before execute

-- H) Integration / worker pause-resume plan (operator)
-- PAUSE before reset:
--   - inbound Meta/WhatsApp/web form webhooks
--   - lead import worker / cron that calls processImportingBatches
--   - any n8n/automation posting to admissions intake
-- RESUME after reset + migrations + smoke:
--   - re-enable webhooks
--   - re-enable import worker
--   - verify one test lead per channel lands Admin-visible / unassigned
;