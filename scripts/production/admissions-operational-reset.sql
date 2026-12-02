-- ISSM Production admissions reset candidate. REVIEW BEFORE EXECUTE.
-- Run the default DRY RUN only. No persistent writes occur with execute=false.
-- Project: ulfpefapjpglqrqbmgxp; verify the project/connection independently.
-- Requires separate owner approval, verified backup, worker quiescence,
-- and disposable-database rehearsal before execute=true is authorized.
-- This script intentionally does not disable constraints, triggers, or RLS.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL app.expected_supabase_ref = 'ulfpefapjpglqrqbmgxp';
SET LOCAL app.confirm_admissions_reset = 'ulfpefapjpglqrqbmgxp';
SET LOCAL app.admissions_reset_execute = 'false';
-- The following remain blank until the owner explicitly approves execution.
SET LOCAL app.admissions_reset_backup_reference = '';
SET LOCAL app.admissions_reset_workers_paused = '';
SET LOCAL app.admissions_reset_approval = '';
SET LOCAL app.admissions_reset_manifest_hash = '';

DO $reset$
DECLARE
  v_inst constant uuid := 'fc4973e1-e90b-4fb4-87f0-790646b0f7e0';
  v_execute boolean := current_setting('app.admissions_reset_execute',true) = 'true';
  -- Explicit allowlist in child-before-parent order. Predicates are trusted static SQL.
  -- Mixed-module tables are filtered to admissions records only.
  v_plan jsonb := $plan$[
    ["push_deliveries", "r.notification_id IN (SELECT n.id FROM public.notifications n WHERE n.institution_id=$1 AND (left(n.category::text,11)='ADMISSIONS_' OR n.event_id IN (SELECT e.id FROM public.notification_events e WHERE e.institution_id=$1 AND left(e.source_entity_type::text,10)='ADMISSION_')))"],
    ["notifications", "(left(r.category::text,11)='ADMISSIONS_' OR r.event_id IN (SELECT e.id FROM public.notification_events e WHERE e.institution_id=$1 AND left(e.source_entity_type::text,10)='ADMISSION_'))"],
    ["admission_whatsapp_assignment_events", "true"],
    ["admission_whatsapp_messages", "true"],
    ["admission_whatsapp_conversations", "true"],
    ["admission_whatsapp_inbound_messages", "true"],
    ["admission_whatsapp_ops_alerts", "true"],
    ["admission_communication_job_recipients", "r.job_id IN (SELECT j.id FROM public.admission_communication_jobs j WHERE j.institution_id=$1 AND j.module_code::text='ADMISSIONS')"],
    ["admission_communication_attempts", "r.job_id IN (SELECT j.id FROM public.admission_communication_jobs j WHERE j.institution_id=$1 AND j.module_code::text='ADMISSIONS')"],
    ["admission_communication_reminders", "(r.lead_id IS NOT NULL OR r.application_id IS NOT NULL)"],
    ["admission_communication_jobs", "r.module_code::text='ADMISSIONS'"],
    ["institution_email_drafts", "r.module_code::text='ADMISSIONS'"],
    ["admission_domain_events", "left(r.aggregate_type::text,10)='ADMISSION_'"],
    ["admission_lead_deletion_notify_intents", "true"],
    ["admission_lead_deletion_jobs", "true"],
    ["admission_deleted_leads", "true"],
    ["admission_vendor_acknowledgements", "true"],
    ["admission_integration_intake_events", "true"],
    ["admission_integration_batches", "true"],
    ["admission_application_intake_receipts", "true"],
    ["admission_application_invitations", "true"],
    ["admission_document_upload_tokens", "true"],
    ["admission_form_answers", "true"],
    ["admission_form_submissions", "true"],
    ["admission_lead_duplicate_submissions", "true"],
    ["admission_lead_source_attributions", "true"],
    ["admission_lead_primary_source_changes", "true"],
    ["admission_lead_closing_source_changes", "true"],
    ["admission_lead_assignment_events", "true"],
    ["admission_lead_crm_events", "true"],
    ["admission_lead_calls", "true"],
    ["admission_lead_followups", "true"],
    ["admission_crm_tasks", "true"],
    ["admission_lead_import_rows", "true"],
    ["admission_lead_import_batches", "true"],
    ["admission_application_import_batches", "true"],
    ["admission_student_handover_events", "true"],
    ["admission_student_handovers", "true"],
    ["admission_confirmation_events", "true"],
    ["admission_confirmations", "true"],
    ["admission_offer_events", "true"],
    ["admission_offers", "true"],
    ["admission_selection_events", "true"],
    ["admission_selection_decisions", "true"],
    ["admission_interview_evaluation_scores", "true"],
    ["admission_interview_evaluations", "true"],
    ["admission_interview_panel_assignments", "true"],
    ["admission_interview_events", "true"],
    ["admission_interviews", "true"],
    ["admission_r1_decision_events", "true"],
    ["admission_r1_decisions", "true"],
    ["admission_met_attempt_answers", "true"],
    ["admission_met_evaluation_events", "true"],
    ["admission_met_monitoring_snapshots", "true"],
    ["admission_met_monitoring_events", "true"],
    ["admission_met_attempts", "true"],
    ["admission_assessment_attempts", "true"],
    ["admission_document_verification_events", "true"],
    ["admission_application_documents", "true"],
    ["admission_eligibility_rule_results", "true"],
    ["admission_eligibility_events", "true"],
    ["admission_eligibility_reviews", "true"],
    ["admission_fee_discussions", "true"],
    ["admission_counsellor_discussions", "true"],
    ["admission_journey_stage_events", "true"],
    ["admission_leads", "true"],
    ["admission_applications", "true"],
    ["admission_applicants", "true"]
  ]$plan$::jsonb;
  v_protected constant text[] := ARRAY[
    'auth.users','public.users','public.admissions_staff_memberships',
    'public.institutions','public.programmes','public.campuses',
    'public.admission_integrations','public.admission_integration_secrets',
    'public.admission_integration_programme_mappings','public.admission_integration_field_mappings',
    'public.admission_lead_sources','public.admission_program_offerings',
    'public.admission_communication_templates','public.admission_communication_channels',
    'public.admission_communication_channel_secrets','public.admission_automation_rules',
    'public.admission_assessment_definitions','public.admission_document_types',
    'public.admission_lead_deletion_events','public.admission_met_monitoring_access_audit',
    'public.admission_whatsapp_consent','public.admission_communication_consents',
    'public.institution_email_consents','public.admission_whatsapp_webhook_events',
    'public.notification_events','public.notification_operations','public.email_deliveries',
    'public.audit_logs','public.data_protection_deletion_requests',
    'public.student_profiles','public.student_academic_enrolments',
    'public.student_auth_invite_leases','public.notification_preferences','public.push_subscriptions'
  ];
  v_item jsonb; v_table text; v_pred text; v_child_pred text; v_fk record;
  v_before jsonb := '{}'::jsonb; v_total jsonb := '{}'::jsonb;
  v_keep jsonb := '{}'::jsonb; v_problems jsonb := '[]'::jsonb;
  v_count bigint; v_n bigint; v_deleted bigint; v_total_after bigint;
  v_hash text; v_join text; v_parent text; v_child text;
BEGIN
  IF current_setting('app.expected_supabase_ref',true) IS DISTINCT FROM 'ulfpefapjpglqrqbmgxp'
     OR current_setting('app.confirm_admissions_reset',true) IS DISTINCT FROM 'ulfpefapjpglqrqbmgxp'
     OR NOT EXISTS (SELECT 1 FROM public.institutions WHERE id=v_inst AND name='ISSM') THEN
    RAISE EXCEPTION 'Wrong project/institution or missing operator identity confirmation';
  END IF;
  IF v_execute AND (coalesce(current_setting('app.admissions_reset_backup_reference',true),'')=''
    OR current_setting('app.admissions_reset_workers_paused',true) IS DISTINCT FROM 'confirmed'
    OR current_setting('app.admissions_reset_approval',true) IS DISTINCT FROM 'approved') THEN
    RAISE EXCEPTION 'Execution requires separately verified backup, quiescence and owner approval';
  END IF;
  -- Lock only for authorized execution. No table locks are taken for the dry run.
  IF v_execute THEN
    FOR v_table IN SELECT x->>0 FROM jsonb_array_elements(v_plan) x ORDER BY 1 LOOP
      EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',v_table);
    END LOOP;
  END IF;
  -- Stop rather than delete academic-linked, storage-bearing, consent or audit material.
  IF EXISTS (SELECT 1 FROM public.admission_student_handovers WHERE institution_id=v_inst AND (student_profile_id IS NOT NULL OR academic_enrollment_id IS NOT NULL OR status='COMPLETED')) THEN
    v_problems := v_problems || jsonb_build_array('Academics-linked handover requires separate review');
  END IF;
  IF EXISTS (SELECT 1 FROM public.admission_lead_import_batches WHERE institution_id=v_inst AND status='IMPORTING') THEN
    v_problems := v_problems || jsonb_build_array('Import still in progress');
  END IF;
  IF EXISTS (SELECT 1 FROM public.admission_application_documents WHERE institution_id=v_inst)
     OR EXISTS (SELECT 1 FROM public.admission_met_monitoring_snapshots WHERE institution_id=v_inst) THEN
    v_problems := v_problems || jsonb_build_array('Documents/monitoring storage references require separate review');
  END IF;
  IF EXISTS (SELECT 1 FROM public.admission_whatsapp_consent WHERE institution_id=v_inst)
     OR EXISTS (SELECT 1 FROM public.admission_met_monitoring_access_audit WHERE institution_id=v_inst) THEN
    v_problems := v_problems || jsonb_build_array('Consent/monitoring audit retention requires separate review');
  END IF;
  IF EXISTS (SELECT 1 FROM public.admission_communication_jobs WHERE institution_id=v_inst AND module_code::text='ADMISSIONS' AND status::text NOT IN ('FAILED','SENT','DELIVERED','READ','CANCELLED','SKIPPED')) THEN
    v_problems := v_problems || jsonb_build_array('Nonterminal admissions communication jobs: drain/cancel safely first');
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_plan) LOOP
    v_table := v_item->>0; v_pred := v_item->>1;
    -- Scope every operation, even on tables dedicated to admissions.
    EXECUTE format('SELECT count(*) FROM public.%I r WHERE r.institution_id=$1 AND (%s)',v_table,v_pred) INTO v_count USING v_inst;
    EXECUTE format('SELECT count(*) FROM public.%I',v_table) INTO v_n;
    v_before := v_before || jsonb_build_object(v_table,v_count);
    v_total := v_total || jsonb_build_object(v_table,v_n);
  END LOOP;
  FOREACH v_table IN ARRAY v_protected LOOP
    EXECUTE format('SELECT count(*) FROM %s',v_table::regclass) INTO v_n;
    v_keep := v_keep || jsonb_build_object(v_table,v_n);
  END LOOP;
  -- Check real FKs for ALL planned parents. Reject any child outside the selected
  -- deletion set, including SET NULL and CASCADE relationships. No implicit
  -- mutation of another institution or a retained table is permitted.
  FOR v_fk IN
    SELECT c.oid,c.conrelid,c.confrelid,c.conkey,c.confkey,c.conname,
           pc.relname AS parent_name,cc.relname AS child_name,cn.nspname AS child_schema
    FROM pg_constraint c
    JOIN pg_class pc ON pc.oid=c.confrelid
    JOIN pg_namespace pn ON pn.oid=pc.relnamespace
    JOIN pg_class cc ON cc.oid=c.conrelid
    JOIN pg_namespace cn ON cn.oid=cc.relnamespace
    WHERE c.contype='f' AND pn.nspname='public'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_plan) x WHERE x->>0=pc.relname)
  LOOP
    SELECT string_agg(format('c.%I=p.%I',ca.attname,pa.attname),' AND ' ORDER BY k.ord)
    INTO v_join
    FROM unnest(v_fk.conkey,v_fk.confkey) WITH ORDINALITY k(ck,pk,ord)
    JOIN pg_attribute ca ON ca.attrelid=v_fk.conrelid AND ca.attnum=k.ck
    JOIN pg_attribute pa ON pa.attrelid=v_fk.confrelid AND pa.attnum=k.pk;
    SELECT replace(x->>1,'r.','p.') INTO v_pred FROM jsonb_array_elements(v_plan) x WHERE x->>0=v_fk.parent_name;
    v_parent := format('p.institution_id=$1 AND (%s)',v_pred);
    SELECT replace(x->>1,'r.','c.') INTO v_child_pred FROM jsonb_array_elements(v_plan) x WHERE x->>0=v_fk.child_name AND v_fk.child_schema='public';
    v_child := CASE WHEN v_child_pred IS NULL THEN 'false' ELSE format('c.institution_id=$1 AND (%s)',v_child_pred) END;
    EXECUTE format('SELECT count(*) FROM %s c JOIN %s p ON %s WHERE (%s) AND (%s) IS NOT TRUE',
      v_fk.conrelid::regclass,v_fk.confrelid::regclass,v_join,v_parent,v_child) INTO v_n USING v_inst;
    IF v_n>0 THEN
      v_problems := v_problems || jsonb_build_array(format('%s: %s referencing rows outside approved reset set',v_fk.conname,v_n));
    END IF;
  END LOOP;
  v_hash := md5(v_before::text || v_keep::text || v_total::text);
  PERFORM set_config('app.admissions_reset_report',jsonb_build_object('institution',v_inst,'execute',v_execute,'delete_estimate',v_before,'protected_counts',v_keep,'manifest_hash',v_hash,'blockers',v_problems)::text,true);
  IF NOT v_execute THEN RETURN; END IF;
  IF jsonb_array_length(v_problems)>0 THEN RAISE EXCEPTION 'Reset blocked: %',v_problems; END IF;
  IF current_setting('app.admissions_reset_manifest_hash',true) IS DISTINCT FROM v_hash THEN
    RAISE EXCEPTION 'Live inventory changed or reviewed manifest hash is missing; rerun dry-run';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_plan) LOOP
    v_table := v_item->>0; v_pred := v_item->>1;
    EXECUTE format('DELETE FROM public.%I r WHERE r.institution_id=$1 AND (%s)',v_table,v_pred) USING v_inst;
    GET DIAGNOSTICS v_deleted=ROW_COUNT;
    IF v_deleted IS DISTINCT FROM (v_before->>v_table)::bigint THEN
      RAISE EXCEPTION 'Unexpected deletion count for %: % expected %',v_table,v_deleted,v_before->>v_table;
    END IF;
  END LOOP;
  -- Assert inside transaction: every selected table empty for ISSM, every
  -- other/nonselected row count unchanged, all protected table counts intact.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_plan) LOOP
    v_table := v_item->>0; v_pred := v_item->>1;
    EXECUTE format('SELECT count(*) FROM public.%I r WHERE r.institution_id=$1 AND (%s)',v_table,v_pred) INTO v_n USING v_inst;
    EXECUTE format('SELECT count(*) FROM public.%I',v_table) INTO v_total_after;
    IF v_n<>0 OR v_total_after <> (v_total->>v_table)::bigint-(v_before->>v_table)::bigint THEN
      RAISE EXCEPTION 'Reset postcondition failed for %',v_table;
    END IF;
  END LOOP;
  FOREACH v_table IN ARRAY v_protected LOOP
    EXECUTE format('SELECT count(*) FROM %s',v_table::regclass) INTO v_n;
    IF v_n IS DISTINCT FROM (v_keep->>v_table)::bigint THEN RAISE EXCEPTION 'Protected row count changed: %',v_table; END IF;
  END LOOP;
  PERFORM set_config('app.admissions_reset_report',jsonb_build_object('institution',v_inst,'execute',true,'deleted',v_before,'protected_counts',v_keep,'manifest_hash',v_hash,'blockers','[]'::jsonb,'postconditions','PASS')::text,true);
END;
$reset$;
SELECT current_setting('app.admissions_reset_report',true)::jsonb AS reset_report;
-- Default dry-run commits only reads. Authorized execute may commit only if every assertion passed.
COMMIT;
