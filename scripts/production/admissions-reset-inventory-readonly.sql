-- ISSM-OS Production admissions preflight inventory (READ ONLY).
-- Target project: ulfpefapjpglqrqbmgxp
--
-- Usage (explicit Production connection only; never against QA):
--   psql "$ISSM_PRODUCTION_READONLY_DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f scripts/production/admissions-reset-inventory-readonly.sql
--
-- This script performs SELECT inventory only. It does not DELETE.

\set ON_ERROR_STOP on

SELECT current_database() AS database,
       current_setting('server_version') AS server_version,
       now() AT TIME ZONE 'UTC' AS inventoried_at_utc;

WITH counts AS (
  SELECT 'admission_leads_active' AS metric, count(*)::bigint AS n
    FROM public.admission_leads WHERE deleted_at IS NULL
  UNION ALL
  SELECT 'admission_leads_archived', count(*)
    FROM public.admission_leads WHERE deleted_at IS NOT NULL
  UNION ALL
  SELECT 'admission_leads_unassigned_active', count(*)
    FROM public.admission_leads
   WHERE deleted_at IS NULL AND assigned_to_user_id IS NULL
  UNION ALL
  SELECT 'admission_leads_assigned_active', count(*)
    FROM public.admission_leads
   WHERE deleted_at IS NULL AND assigned_to_user_id IS NOT NULL
  UNION ALL
  SELECT 'admission_applicants', count(*) FROM public.admission_applicants
  UNION ALL
  SELECT 'admission_applications', count(*) FROM public.admission_applications
  UNION ALL
  SELECT 'admission_lead_followups', count(*) FROM public.admission_lead_followups
  UNION ALL
  SELECT 'admission_lead_calls', count(*) FROM public.admission_lead_calls
  UNION ALL
  SELECT 'admission_crm_tasks', count(*) FROM public.admission_crm_tasks
  UNION ALL
  SELECT 'admission_lead_assignment_events', count(*) FROM public.admission_lead_assignment_events
  UNION ALL
  SELECT 'admission_lead_crm_events', count(*) FROM public.admission_lead_crm_events
  UNION ALL
  SELECT 'admission_lead_import_batches', count(*) FROM public.admission_lead_import_batches
  UNION ALL
  SELECT 'admission_lead_import_batches_active', count(*)
    FROM public.admission_lead_import_batches WHERE archived_at IS NULL
  UNION ALL
  SELECT 'admission_lead_import_batches_archived', count(*)
    FROM public.admission_lead_import_batches WHERE archived_at IS NOT NULL
  UNION ALL
  SELECT 'admission_lead_import_rows', count(*) FROM public.admission_lead_import_rows
  UNION ALL
  SELECT 'admission_lead_import_batches_importing', count(*)
    FROM public.admission_lead_import_batches WHERE status = 'IMPORTING'
  UNION ALL
  SELECT 'admission_lead_duplicate_submissions', count(*)
    FROM public.admission_lead_duplicate_submissions
  UNION ALL
  SELECT 'admission_lead_source_attributions', count(*)
    FROM public.admission_lead_source_attributions
  UNION ALL
  SELECT 'admission_counsellor_discussions', count(*)
    FROM public.admission_counsellor_discussions
  UNION ALL
  SELECT 'admission_fee_discussions', count(*) FROM public.admission_fee_discussions
  UNION ALL
  SELECT 'admission_interviews', count(*) FROM public.admission_interviews
  UNION ALL
  SELECT 'admission_assessment_attempts', count(*) FROM public.admission_assessment_attempts
  UNION ALL
  SELECT 'admission_offers', count(*) FROM public.admission_offers
  UNION ALL
  SELECT 'admission_confirmations', count(*) FROM public.admission_confirmations
  UNION ALL
  SELECT 'admission_student_handovers', count(*) FROM public.admission_student_handovers
  UNION ALL
  SELECT 'admission_student_handovers_with_academic_link', count(*)
    FROM public.admission_student_handovers
   WHERE student_profile_id IS NOT NULL
      OR academic_enrollment_id IS NOT NULL
      OR status = 'COMPLETED'
  UNION ALL
  SELECT 'admission_lead_deletion_events_retained_audit', count(*)
    FROM public.admission_lead_deletion_events
  UNION ALL
  SELECT 'admission_import_history_deletion_audit_retained', count(*)
    FROM public.audit_logs WHERE action = 'LEAD_IMPORT_HISTORY_DELETED'
  UNION ALL
  SELECT 'users_active', count(*) FROM public.users WHERE status = 'ACTIVE'
  UNION ALL
  SELECT 'admissions_staff_memberships_active', count(*)
    FROM public.admissions_staff_memberships WHERE status = 'ACTIVE'
  UNION ALL
  SELECT 'institutions', count(*) FROM public.institutions
  UNION ALL
  SELECT 'programmes', count(*) FROM public.programmes
)
SELECT metric, n AS row_count
FROM counts
ORDER BY metric;

-- Foreign keys referencing admission_leads (dependency discovery)
SELECT
  conrelid::regclass AS referencing_table,
  confrelid::regclass AS referenced_table,
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype = 'f'
  AND confrelid = 'public.admission_leads'::regclass
ORDER BY referencing_table::text, conname;

-- Protected configuration presence (counts only; no secrets)
SELECT 'admission_lead_sources' AS config_table, count(*)::bigint AS n
  FROM public.admission_lead_sources
UNION ALL
SELECT 'admission_program_offerings', count(*) FROM public.admission_program_offerings
UNION ALL
SELECT 'admission_assessment_definitions', count(*) FROM public.admission_assessment_definitions
UNION ALL
SELECT 'admission_document_types', count(*) FROM public.admission_document_types
ORDER BY 1;
