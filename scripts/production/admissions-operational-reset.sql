-- ISSM-OS Production admissions OPERATIONAL data reset
-- Target project: ulfpefapjpglqrqbmgxp
--
-- *** DESTRUCTIVE — DO NOT RUN WITHOUT EXPLICIT USER APPROVAL ***
--
-- Safety:
--   1. Requires session GUCs:
--        SET app.expected_supabase_ref = 'ulfpefapjpglqrqbmgxp';
--        SET app.confirm_admissions_reset = 'ulfpefapjpglqrqbmgxp';
--   2. Dry-run mode (default): SET app.admissions_reset_execute = 'false';
--   3. Execute mode:          SET app.admissions_reset_execute = 'true';
--   4. Does NOT truncate auth.users, staff, institutions, programmes, templates,
--      integration credentials, academics, or placements.
--   5. Aborts if any admission_student_handovers row is linked to an academic student
--      that must be retained (reports dependency for approval review).
--
-- Recommended flow:
--   A) Run scripts/production/admissions-reset-inventory-readonly.sql
--   B) Take a verified backup / PITR snapshot
--   C) Pause inbound lead integrations and import workers
--   D) Run this script in dry-run mode; review deleted_estimate rows
--   E) After explicit approval, re-run with app.admissions_reset_execute = 'true'

\set ON_ERROR_STOP on

DO $$
DECLARE
  v_ref text := current_setting('app.expected_supabase_ref', true);
  v_confirm text := current_setting('app.confirm_admissions_reset', true);
  v_execute text := coalesce(current_setting('app.admissions_reset_execute', true), 'false');
  v_handover_linked bigint := 0;
  v_estimate jsonb := '{}'::jsonb;
BEGIN
  IF v_ref IS DISTINCT FROM 'ulfpefapjpglqrqbmgxp'
     OR v_confirm IS DISTINCT FROM 'ulfpefapjpglqrqbmgxp' THEN
    RAISE EXCEPTION
      'Refusing admissions reset: set app.expected_supabase_ref and app.confirm_admissions_reset to ulfpefapjpglqrqbmgxp';
  END IF;

  -- Dependency gate: completed handovers linked into Academics must be reviewed.
  IF to_regclass('public.admission_student_handovers') IS NOT NULL THEN
    EXECUTE $q$
      SELECT count(*)
      FROM public.admission_student_handovers h
      WHERE h.student_profile_id IS NOT NULL
         OR h.academic_enrollment_id IS NOT NULL
         OR h.status = 'COMPLETED'
    $q$ INTO v_handover_linked;
  END IF;

  IF v_handover_linked > 0 THEN
    RAISE EXCEPTION
      'Refusing reset: % admission_student_handovers row(s) link Academics (student_profile/enrollment/COMPLETED). Resolve in approval review before execute.',
      v_handover_linked;
  END IF;

  -- Build deletion estimate (always)
  SELECT jsonb_object_agg(metric, n)
  INTO v_estimate
  FROM (
    SELECT 'admission_lead_import_rows' AS metric, count(*)::bigint AS n FROM public.admission_lead_import_rows
    UNION ALL SELECT 'admission_lead_import_batches', count(*) FROM public.admission_lead_import_batches
    UNION ALL SELECT 'admission_lead_duplicate_submissions', count(*) FROM public.admission_lead_duplicate_submissions
    UNION ALL SELECT 'admission_lead_source_attributions', count(*) FROM public.admission_lead_source_attributions
    UNION ALL SELECT 'admission_lead_assignment_events', count(*) FROM public.admission_lead_assignment_events
    UNION ALL SELECT 'admission_lead_crm_events', count(*) FROM public.admission_lead_crm_events
    UNION ALL SELECT 'admission_lead_calls', count(*) FROM public.admission_lead_calls
    UNION ALL SELECT 'admission_lead_followups', count(*) FROM public.admission_lead_followups
    UNION ALL SELECT 'admission_crm_tasks', count(*) FROM public.admission_crm_tasks
    UNION ALL SELECT 'admission_assessment_attempts', count(*) FROM public.admission_assessment_attempts
    UNION ALL SELECT 'admission_interviews', count(*) FROM public.admission_interviews
    UNION ALL SELECT 'admission_offers', count(*) FROM public.admission_offers
    UNION ALL SELECT 'admission_confirmations', count(*) FROM public.admission_confirmations
    UNION ALL SELECT 'admission_student_handovers', count(*) FROM public.admission_student_handovers
    UNION ALL SELECT 'admission_applications', count(*) FROM public.admission_applications
    UNION ALL SELECT 'admission_applicants', count(*) FROM public.admission_applicants
    UNION ALL SELECT 'admission_leads_active', count(*) FROM public.admission_leads WHERE deleted_at IS NULL
    UNION ALL SELECT 'admission_leads_archived', count(*) FROM public.admission_leads WHERE deleted_at IS NOT NULL
  ) s;

  RAISE NOTICE 'ADMISSIONS_RESET_ESTIMATE %', v_estimate;

  IF lower(v_execute) <> 'true' THEN
    RAISE NOTICE 'DRY_RUN_ONLY — no rows deleted. Set app.admissions_reset_execute=true after explicit approval.';
    RETURN;
  END IF;

  -- Ordered deletes (children before parents). Prefer DELETE over TRUNCATE CASCADE.
  -- Import staging
  DELETE FROM public.admission_lead_import_rows;
  DELETE FROM public.admission_lead_import_batches;

  -- Lead graph children
  DELETE FROM public.admission_lead_duplicate_submissions;
  DELETE FROM public.admission_lead_source_attributions;
  DELETE FROM public.admission_lead_assignment_events;
  DELETE FROM public.admission_lead_crm_events;
  DELETE FROM public.admission_lead_calls;
  DELETE FROM public.admission_lead_followups;
  DELETE FROM public.admission_crm_tasks;

  -- Pipeline (application-linked operational data)
  DELETE FROM public.admission_assessment_attempts;
  DELETE FROM public.admission_interview_evaluation_scores;
  DELETE FROM public.admission_interview_evaluations;
  DELETE FROM public.admission_interview_panel_assignments;
  DELETE FROM public.admission_interview_events;
  DELETE FROM public.admission_interviews;
  DELETE FROM public.admission_offer_events;
  DELETE FROM public.admission_offers;
  DELETE FROM public.admission_selection_events;
  DELETE FROM public.admission_selection_decisions;
  DELETE FROM public.admission_confirmation_events;
  DELETE FROM public.admission_confirmations;
  DELETE FROM public.admission_student_handover_events;
  DELETE FROM public.admission_student_handovers;
  DELETE FROM public.admission_document_verification_events;
  DELETE FROM public.admission_application_documents;
  DELETE FROM public.admission_eligibility_rule_results;
  DELETE FROM public.admission_eligibility_reviews;
  DELETE FROM public.admission_eligibility_events;
  DELETE FROM public.admission_fee_discussions;
  DELETE FROM public.admission_counsellor_discussions;
  DELETE FROM public.admission_r1_decision_events;
  DELETE FROM public.admission_r1_decisions;
  DELETE FROM public.admission_journey_stage_events;
  DELETE FROM public.admission_applications;
  DELETE FROM public.admission_applicants;

  -- Leads last
  DELETE FROM public.admission_leads;

  RAISE NOTICE 'ADMISSIONS_RESET_EXECUTED';
END $$;

-- Post-condition report (run after either dry-run or execute)
SELECT 'admission_leads' AS table_name, count(*)::bigint AS remaining FROM public.admission_leads
UNION ALL SELECT 'admission_applicants', count(*) FROM public.admission_applicants
UNION ALL SELECT 'admission_applications', count(*) FROM public.admission_applications
UNION ALL SELECT 'admission_lead_import_batches', count(*) FROM public.admission_lead_import_batches
UNION ALL SELECT 'admissions_staff_memberships', count(*) FROM public.admissions_staff_memberships
UNION ALL SELECT 'institutions', count(*) FROM public.institutions
UNION ALL SELECT 'programmes', count(*) FROM public.programmes
UNION ALL SELECT 'admission_program_offerings', count(*) FROM public.admission_program_offerings
UNION ALL SELECT 'admission_lead_sources', count(*) FROM public.admission_lead_sources
ORDER BY 1;
