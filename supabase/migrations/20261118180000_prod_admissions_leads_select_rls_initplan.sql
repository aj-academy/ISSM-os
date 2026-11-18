-- ISSM College OS
-- Production-Compatible RLS InitPlan Optimization for public.admission_leads SELECT policy.
--
-- Verified live Production policy (ulfpefapjpglqrqbmgxp, read-only pg_policies check 2026-11-18):
--   admission_leads_select_reader (PERMISSIVE, FOR SELECT, TO authenticated):
--     ((institution_id = current_app_user_institution_id()) AND is_admissions_leads_reader())
--
-- Why separate from QA migration 20261118103000:
--   QA (wfjfqrhrvfxhtehipnwv) currently carries unmerged counsellor-assignment scope migrations
--   (20261113130000 / 20261113140000), whereas Production enforces the institution-wide central
--   Admissions reader policy above. This migration preserves Production's exact approved access
--   model with ZERO permission narrowing or widening.
--
-- Fix:
--   Wrap both zero-argument, row-independent STABLE SECURITY DEFINER helpers in uncorrelated
--   (select ...) scalar subqueries so PostgreSQL hoists them to per-statement InitPlans
--   (evaluated 1x per statement via One-Time Filter instead of once per scanned row).
--
-- Preserves:
--   - Policy name: admission_leads_select_reader
--   - Table / command / mode: public.admission_leads, FOR SELECT, PERMISSIVE
--   - Target role: authenticated
--   - Exact institution-wide central Admissions visibility (Admin, Manager, Counsellor)
--   - Exact inactive-staff, non-Admissions, and cross-institution denial
--   - Zero table, column, index, RPC, function, or INSERT/UPDATE policy changes
--
-- Governance:
--   Do NOT apply to Production without explicit approval and allowlist entry.
--   Do NOT apply persistently to QA (would overwrite QA's Option A counsellor-scope policy);
--   verify on QA only inside a rolled-back transaction via
--   scripts/qa/prod-admissions-leads-rls-initplan-sandbox-verify.mjs.
--
-- Rollback (exact Production inverse):
--   alter policy admission_leads_select_reader
--     on public.admission_leads
--     to authenticated
--     using (
--       institution_id = public.current_app_user_institution_id()
--       and public.is_admissions_leads_reader()
--     );

alter policy admission_leads_select_reader
  on public.admission_leads
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
  );
