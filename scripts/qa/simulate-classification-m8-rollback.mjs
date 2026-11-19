/**
 * Rollback-only QA simulation for:
 *   1. Scenario A: Classifying only the 12 PROVISION_MANIFEST accounts to TEST (pre-Migration 8)
 *   2. Scenario B: Adding 13th account (academics-class-teacher-ui@issm.test), applying Migration 8
 *      (`20261116220000_operational_scope_guard.sql`), verifying the pre-backfill interval,
 *      applying deterministic Cohort-13 TEST backfill + cohort memberships, and checking RLS
 *   3. Scenario C: Classifying the 3 remaining ISSM synthetic student fixtures (`P0` / `PR301*2`)
 *
 * Strictly wrapped in `BEGIN; ... RAISE EXCEPTION 'ROLLBACK_ONLY_REPORT:...'; ROLLBACK;`.
 * Zero committed mutations allowed. Always verifies pre-state invariants afterwards via `read_only: true`.
 */
import fs from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

const FORBIDDEN_FLAGS = ["--commit", "--apply", "--execute", "--write", "--mutate"];
for (const flag of FORBIDDEN_FLAGS) {
  if (process.argv.includes(flag)) {
    console.error(`REFUSED: simulate-classification-m8-rollback.mjs is rollback-only (${flag} rejected).`);
    process.exit(2);
  }
}

const ROOT = process.cwd();
const qaEnv = fs.existsSync(path.join(ROOT, ".env.qa.local"))
  ? parseEnvContent(fs.readFileSync(path.join(ROOT, ".env.qa.local"), "utf8"))
  : {};
const storageEnv = fs.existsSync(path.join(ROOT, ".env.storage-qa.local"))
  ? parseEnvContent(fs.readFileSync(path.join(ROOT, ".env.storage-qa.local"), "utf8"))
  : {};

const url = String(storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const pat = String(storageEnv.SUPABASE_ACCESS_TOKEN || "").trim();

if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}

const m8Path = path.join(ROOT, "supabase/migrations/20261116220000_operational_scope_guard.sql");
const migration8Sql = fs.readFileSync(m8Path, "utf8");

if (/\bcommit\b/i.test(migration8Sql) || /\bend\s+transaction\b/i.test(migration8Sql) || /^\s*begin\s*;/im.test(migration8Sql)) {
  console.error("REFUSED: Migration 8 SQL contains unsafe transaction boundary tokens.");
  process.exit(2);
}

const MANIFEST_12_EMAILS = [
  "academics-admin-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-student-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "admissions-counsellor-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "gsa-ui@issm.test",
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
  "placements-student-ui@issm.test",
];

const EXTRA_STUDENT_EMAILS = [
  "p0.p010682301@issm-qa.test",
  "pr301-confirm-gap-1793344586712@example.test",
  "pr301-confirm-gap-1793344846231@example.test",
];

const simSql = `
BEGIN;

create or replace function pg_temp.impersonate_qa_actor(p_email text)
returns uuid
language plpgsql
as $fn$
declare
  v_uid uuid;
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  select u.id into v_uid from public.users u where lower(u.email) = lower(p_email);
  if v_uid is null then
    raise exception 'Actor missing in QA: %', p_email;
  end if;
  execute 'set local role authenticated';
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated', 'aud', 'authenticated')::text,
    true
  );
  return v_uid;
end;
$fn$;

create or replace function pg_temp.reset_qa_actor()
returns void
language plpgsql
as $fn$
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
end;
$fn$;

DO $sim_p1$
declare
  v_uid uuid;
  v_phase1 jsonb := '{}'::jsonb;
  v_actor text;
  v_sp int;
  v_fp int;
begin
  for v_uid in
    select id from public.users
    where lower(email) = any(ARRAY[${MANIFEST_12_EMAILS.map((e) => `'${e}'`).join(", ")}])
    order by email
  loop
    perform public.classify_user_data_class(
      v_uid,
      'TEST',
      'PROVISION_MANIFEST',
      'Rollback-only QA simulation Phase 1'
    );
  end loop;

  foreach v_actor in array ARRAY[
    'academics-admin-ui@issm.test',
    'academics-faculty-ui@issm.test',
    'academics-coordinator-ui@issm.test',
    'academics-class-teacher-ui@issm.test',
    'academics-student-ui@issm.test',
    'placements-student-ui@issm.test'
  ] loop
    perform pg_temp.impersonate_qa_actor(v_actor);
    select count(*)::int into v_sp from public.student_profiles;
    select count(*)::int into v_fp from public.faculty_profiles;
    perform pg_temp.reset_qa_actor();
    v_phase1 := v_phase1 || jsonb_build_object(
      v_actor,
      jsonb_build_object('student_profiles', v_sp, 'faculty_profiles', v_fp)
    );
  end loop;

  perform set_config('issm.sim_phase1', v_phase1::text, true);
end $sim_p1$;

DO $sim_p2$
declare
  v_ct_id uuid;
  v_gsa_id uuid;
  v_gsa_test_scope uuid;
  v_inst_id uuid := '6131c818-b55b-4ca1-9c48-0d885c32bc8d'::uuid;
  v_real_memberships int;
  v_phase2_profiles jsonb := '{}'::jsonb;
  v_actor text;
  v_sp int;
  v_fp int;
begin
  perform pg_temp.reset_qa_actor();
  select id into v_ct_id from public.users where lower(email) = 'academics-class-teacher-ui@issm.test';
  select id into v_gsa_id from public.users where lower(email) = 'gsa-ui@issm.test';

  perform public.classify_user_data_class(
    v_ct_id,
    'TEST',
    'ADMIN_VERIFIED',
    'Rollback-only QA simulation Phase 2 class teacher'
  );

  foreach v_actor in array ARRAY[
    'academics-admin-ui@issm.test',
    'academics-faculty-ui@issm.test',
    'academics-coordinator-ui@issm.test',
    'academics-class-teacher-ui@issm.test',
    'academics-student-ui@issm.test',
    'placements-student-ui@issm.test'
  ] loop
    perform pg_temp.impersonate_qa_actor(v_actor);
    select count(*)::int into v_sp from public.student_profiles;
    select count(*)::int into v_fp from public.faculty_profiles;
    perform pg_temp.reset_qa_actor();
    v_phase2_profiles := v_phase2_profiles || jsonb_build_object(
      v_actor,
      jsonb_build_object('student_profiles', v_sp, 'faculty_profiles', v_fp)
    );
  end loop;

  select s.id into v_gsa_test_scope
  from public.data_scopes s
  where s.institution_id = v_inst_id and s.kind = 'TEST' and s.owner_user_id = v_gsa_id;

  -- Pair all 13 TEST actors cleanly with all 13 TEST scopes in institution ISSM, without touching REAL scopes.
  insert into public.data_scope_memberships (scope_id, user_id)
  select s.id, u.id
  from public.data_scopes s
  cross join public.users u
  where s.institution_id = v_inst_id
    and s.kind = 'TEST'
    and u.institution_id = v_inst_id
    and u.data_class = 'TEST'
  on conflict do nothing;

  select count(*)::int into v_real_memberships
  from public.data_scope_memberships m
  join public.data_scopes s on s.id = m.scope_id
  where s.kind = 'REAL';

  perform set_config('issm.sim_gsa_scope', v_gsa_test_scope::text, true);
  perform set_config('issm.sim_phase2_profiles', v_phase2_profiles::text, true);
  perform set_config('issm.sim_real_memberships', v_real_memberships::text, true);
end $sim_p2$;

-- Apply Migration 8 verbatim inside this transactional block
${migration8Sql}

DO $sim_p3$
declare
  v_inst_id uuid := '6131c818-b55b-4ca1-9c48-0d885c32bc8d'::uuid;
  v_gsa_scope uuid := current_setting('issm.sim_gsa_scope', true)::uuid;
  v_pre_stu_enrol int;
  v_pre_stu_pid int;
  v_post_c13 jsonb := '{}'::jsonb;
  v_post_c16 jsonb := '{}'::jsonb;
  v_actor text;
  v_sp int;
  v_fp int;
  v_enrol int;
  v_att_ent int;
  v_pid int;
  v_snap int;
  v_fac int;
  v_ct int;
  v_unknown_sp int;
  v_unknown_enrol int;
  v_unknown_null_houses int;
  v_xinst_sp int;
  v_test_null_houses_visible int;
  v_test_null_houses_updated int;
  v_forged_real_scope_rejected boolean := false;
  v_uid uuid;
  v_report jsonb;
begin
  -- Verify pre-backfill interval right after Migration 8 before deterministic backfill
  perform pg_temp.impersonate_qa_actor('academics-student-ui@issm.test');
  select count(*)::int into v_pre_stu_enrol from public.student_academic_enrolments;
  select count(*)::int into v_pre_stu_pid from public.placement_student_identities;
  perform pg_temp.reset_qa_actor();

  -- Deterministic TEST-only backfill for Cohort 13 (strictly owner/parent-backed; never NULL-creator orphans)
  with c13 as (
    select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
  ),
  c13_students as (
    select id from public.student_profiles where user_id in (select id from c13)
  )
  update public.student_academic_enrolments
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (select id from c13_students);

  update public.faculty_assignments
  set scope_id = v_gsa_scope
  where scope_id is null
    and faculty_profile_id in (
      select id from public.faculty_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.section_class_teacher_assignments
  set scope_id = v_gsa_scope
  where scope_id is null
    and faculty_user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.placement_student_identities
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.academic_attendance_sessions
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  -- Submitted/Locked attendance entries require app.academic_attendance_allow_correction = 'on'
  perform set_config('app.academic_attendance_allow_correction', 'on', true);
  update public.academic_attendance_entries
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );
  perform set_config('app.academic_attendance_allow_correction', '', true);

  update public.academic_attendance_correction_requests
  set scope_id = v_gsa_scope
  where scope_id is null
    and requested_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.academic_houses
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.academic_assessments
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.admission_leads
  set scope_id = v_gsa_scope
  where scope_id is null
    and coalesce(created_by, assigned_to_user_id, updated_by) in (
      select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
    );

  update public.admission_crm_tasks
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, assigned_to_user_id, completed_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or lead_id in (select id from public.admission_leads where scope_id = v_gsa_scope)
    );

  update public.admission_lead_followups
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, completed_by, cancelled_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or lead_id in (select id from public.admission_leads where scope_id = v_gsa_scope)
    );

  update public.admission_applicants
  set scope_id = v_gsa_scope
  where scope_id is null
    and coalesce(user_id, created_by, updated_by) in (
      select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
    );

  update public.admission_applications
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or applicant_id in (select id from public.admission_applicants where scope_id = v_gsa_scope)
    );

  update public.admission_eligibility_reviews
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, reviewed_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or application_id in (select id from public.admission_applications where scope_id = v_gsa_scope)
    );

  update public.admission_selection_decisions
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, decided_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or application_id in (select id from public.admission_applications where scope_id = v_gsa_scope)
    );

  update public.admission_offers
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, issued_by, accepted_by, declined_by, withdrawn_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or application_id in (select id from public.admission_applications where scope_id = v_gsa_scope)
    );

  update public.admission_confirmations
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      coalesce(created_by, confirmed_by, cancelled_by, updated_by) in (
        select id from public.users where institution_id = v_inst_id and data_class = 'TEST'
      )
      or application_id in (select id from public.admission_applications where scope_id = v_gsa_scope)
    );

  update public.admission_domain_events
  set scope_id = v_gsa_scope
  where scope_id is null
    and (
      aggregate_id in (select id from public.admission_leads where scope_id = v_gsa_scope)
      or aggregate_id in (select id from public.admission_applications where scope_id = v_gsa_scope)
    );

  update public.hr_attendance_import_batches
  set scope_id = v_gsa_scope
  where scope_id is null
    and committed_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.hr_attendance_source_rows
  set scope_id = v_gsa_scope
  where scope_id is null
    and import_batch_id in (select id from public.hr_attendance_import_batches where scope_id = v_gsa_scope);

  update public.hr_attendance_raw_events
  set scope_id = v_gsa_scope
  where scope_id is null
    and import_batch_id in (select id from public.hr_attendance_import_batches where scope_id = v_gsa_scope);

  update public.hr_attendance_daily_summaries
  set scope_id = v_gsa_scope
  where scope_id is null
    and import_batch_id in (select id from public.hr_attendance_import_batches where scope_id = v_gsa_scope);

  update public.placement_companies
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.placement_drives
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.placement_eligibility_rules
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.placement_eligibility_generations
  set scope_id = v_gsa_scope
  where scope_id is null
    and created_by in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST');

  update public.placement_eligibility_snapshots
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_id in (select id from public.placement_student_identities where scope_id = v_gsa_scope);

  update public.placement_registrations
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_id in (select id from public.placement_student_identities where scope_id = v_gsa_scope);

  foreach v_actor in array ARRAY[
    'academics-admin-ui@issm.test',
    'academics-faculty-ui@issm.test',
    'academics-coordinator-ui@issm.test',
    'academics-class-teacher-ui@issm.test',
    'academics-student-ui@issm.test',
    'placements-student-ui@issm.test'
  ] loop
    perform pg_temp.impersonate_qa_actor(v_actor);
    select count(*)::int into v_sp from public.student_profiles;
    select count(*)::int into v_fp from public.faculty_profiles;
    select count(*)::int into v_enrol from public.student_academic_enrolments;
    select count(*)::int into v_att_ent from public.academic_attendance_entries;
    select count(*)::int into v_pid from public.placement_student_identities;
    select count(*)::int into v_snap from public.placement_eligibility_snapshots;
    select count(*)::int into v_fac from public.faculty_assignments;
    select count(*)::int into v_ct from public.section_class_teacher_assignments;
    perform pg_temp.reset_qa_actor();
    v_post_c13 := v_post_c13 || jsonb_build_object(
      v_actor,
      jsonb_build_object(
        'student_profiles', v_sp,
        'faculty_profiles', v_fp,
        'enrolments', v_enrol,
        'attendance_entries', v_att_ent,
        'placement_identities', v_pid,
        'eligibility_snapshots', v_snap,
        'faculty_assignments', v_fac,
        'class_teacher_assignments', v_ct
      )
    );
  end loop;

  -- Check UNKNOWN user isolation & unresolved NULL-scope academic_houses behavior
  perform pg_temp.impersonate_qa_actor('academics-student-qa@issm.test');
  select count(*)::int into v_unknown_sp from public.student_profiles;
  select count(*)::int into v_unknown_enrol from public.student_academic_enrolments;
  select count(*)::int into v_unknown_null_houses from public.academic_houses where scope_id is null;
  perform pg_temp.reset_qa_actor();

  -- Check XINST-B actor cannot see ISSM TEST records
  perform pg_temp.impersonate_qa_actor('xinst-b-student@xinst-qa-20261105.test');
  select count(*)::int into v_xinst_sp from public.student_profiles;
  perform pg_temp.reset_qa_actor();

  -- Check TEST actor cannot read/modify NULL-scoped records & cannot forge REAL scope_id
  perform pg_temp.impersonate_qa_actor('academics-admin-ui@issm.test');
  select count(*)::int into v_test_null_houses_visible from public.academic_houses where scope_id is null;
  begin
    update public.academic_houses set name = name where scope_id is null;
    get diagnostics v_test_null_houses_updated = row_count;
  exception
    when sqlstate '42501' then
      v_test_null_houses_updated := 0;
  end;
  begin
    insert into public.placement_companies (institution_id, company_code, company_name, scope_id)
    values (v_inst_id, 'SIM_REAL_FORGE', 'Forge Attempt', 'f06c92a4-7de9-44b2-ba4e-57843c0d80c2'::uuid);
  exception
    when sqlstate '42501' then
      v_forged_real_scope_rejected := true;
  end;
  perform pg_temp.reset_qa_actor();

  -- Scenario C: Also classify the 3 remaining ISSM synthetic students (P0 / PR301x2)
  for v_uid in
    select id from public.users
    where lower(email) = any(ARRAY[${EXTRA_STUDENT_EMAILS.map((e) => `'${e}'`).join(", ")}])
  loop
    perform public.classify_user_data_class(
      v_uid,
      'TEST',
      'ADMIN_VERIFIED',
      'Rollback-only QA simulation Cohort 16 synthetic students'
    );
  end loop;

  insert into public.data_scope_memberships (scope_id, user_id)
  select s.id, u.id
  from public.data_scopes s
  cross join public.users u
  where s.institution_id = v_inst_id
    and s.kind = 'TEST'
    and u.institution_id = v_inst_id
    and u.data_class = 'TEST'
  on conflict do nothing;

  update public.student_academic_enrolments
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  perform set_config('app.academic_attendance_allow_correction', 'on', true);
  update public.academic_attendance_entries
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );
  perform set_config('app.academic_attendance_allow_correction', '', true);

  update public.academic_assessment_marks
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.student_house_assignments
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.admission_student_handovers
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.placement_student_identities
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_profile_id in (
      select id from public.student_profiles where user_id in (select id from public.users where institution_id = v_inst_id and data_class = 'TEST')
    );

  update public.placement_eligibility_snapshots
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_id in (select id from public.placement_student_identities where scope_id = v_gsa_scope);

  update public.placement_registrations
  set scope_id = v_gsa_scope
  where scope_id is null
    and student_id in (select id from public.placement_student_identities where scope_id = v_gsa_scope);

  perform pg_temp.impersonate_qa_actor('academics-admin-ui@issm.test');
  select count(*)::int into v_sp from public.student_profiles;
  select count(*)::int into v_enrol from public.student_academic_enrolments;
  select count(*)::int into v_pid from public.placement_student_identities;
  select count(*)::int into v_att_ent from public.academic_attendance_entries;
  perform pg_temp.reset_qa_actor();
  v_post_c16 := jsonb_build_object(
    'academics_admin_student_profiles', v_sp,
    'academics_admin_enrolments', v_enrol,
    'academics_admin_attendance_entries', v_att_ent,
    'academics_admin_placement_identities', v_pid
  );

  perform pg_temp.impersonate_qa_actor('admissions-admin-ui@issm.test');
  select count(*)::int into v_enrol from public.admission_leads;
  select count(*)::int into v_sp from public.admission_applications;
  select count(*)::int into v_pid from public.admission_confirmations;
  perform pg_temp.reset_qa_actor();
  v_post_c16 := v_post_c16 || jsonb_build_object(
    'admissions_admin_leads', v_enrol,
    'admissions_admin_applications', v_sp,
    'admissions_admin_confirmations', v_pid
  );

  v_report := jsonb_build_object(
    'phase1_12_manifest_only_pre_m8', current_setting('issm.sim_phase1', true)::jsonb,
    'phase2_13_cohort_pre_m8_profiles', current_setting('issm.sim_phase2_profiles', true)::jsonb,
    'real_scope_memberships_count', current_setting('issm.sim_real_memberships', true)::int,
    'pre_backfill_gap_after_m8', jsonb_build_object(
      'academics_student_enrolments', v_pre_stu_enrol,
      'academics_student_placement_identities', v_pre_stu_pid
    ),
    'post_backfill_cohort13', v_post_c13,
    'post_backfill_cohort16_including_p0_pr301', v_post_c16,
    'isolation_guards', jsonb_build_object(
      'unknown_actor_student_profiles_visible', v_unknown_sp,
      'unknown_actor_test_enrolments_visible', v_unknown_enrol,
      'unknown_actor_null_scope_houses_visible', v_unknown_null_houses,
      'xinst_b_actor_student_profiles_visible', v_xinst_sp,
      'test_actor_null_scope_houses_visible', v_test_null_houses_visible,
      'test_actor_null_scope_houses_updated', v_test_null_houses_updated,
      'test_actor_forged_real_scope_rejected_42501', v_forged_real_scope_rejected
    )
  );

  RAISE EXCEPTION 'ROLLBACK_ONLY_REPORT:%', v_report::text USING ERRCODE = 'P0001';
end $sim_p3$;

ROLLBACK;
`;

if (!simSql.trimStart().startsWith("BEGIN;") || !simSql.trimEnd().endsWith("ROLLBACK;") || /\bCOMMIT\b/i.test(simSql) || !simSql.includes("ROLLBACK_ONLY_REPORT:")) {
  console.error("REFUSED: Generated simulation SQL failed rollback-only structural assertions.");
  process.exit(2);
}

async function mgmtSql(query, { readOnly }) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, read_only: readOnly }),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

const simResponse = await mgmtSql(simSql, { readOnly: false });
let simMessage = simResponse.text;
try {
  const outer = JSON.parse(simResponse.text);
  if (typeof outer?.message === "string") simMessage = outer.message;
} catch {
  // Keep raw text fallback when response body is not JSON
}

const reportMarker = "ROLLBACK_ONLY_REPORT:";
const idx = simMessage.indexOf(reportMarker);
let simulationReport = null;
if (idx !== -1) {
  const afterMarker = simMessage.slice(idx + reportMarker.length);
  const jsonStart = afterMarker.indexOf("{");
  if (jsonStart !== -1) {
    let depth = 0;
    let endIdx = -1;
    let inStr = false;
    let escaped = false;
    for (let i = jsonStart; i < afterMarker.length; i++) {
      const ch = afterMarker[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === "\"") inStr = false;
      } else if (ch === "\"") {
        inStr = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    if (endIdx !== -1) {
      const rawJson = afterMarker.slice(jsonStart, endIdx);
      try {
        simulationReport = JSON.parse(rawJson);
      } catch {
        simulationReport = null;
      }
    }
  }
}

// Mandatory post-rollback read-only verification proving ZERO committed mutations on QA
const postRes = await mgmtSql(
  `
  select
    (select count(*)::int from supabase_migrations.schema_migrations) as ledger_total,
    (select count(*)::int from public.users where data_class = 'TEST') as classified_test_users,
    (select count(*)::int from public.users where data_class = 'REAL') as classified_real_users,
    (select count(*)::int from public.users where data_class = 'UNKNOWN') as unclassified_unknown_users,
    (select count(*)::int from public.data_scopes) as data_scopes_count,
    (select count(*)::int from public.data_scope_memberships) as data_scope_memberships_count,
    exists(
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'student_academic_enrolments'
        and column_name = 'scope_id'
    ) as enrolment_has_scope_id;
  `,
  { readOnly: true },
);

if (!postRes.ok) {
  throw new Error(`Post-rollback read-only check failed HTTP ${postRes.status}: ${postRes.text}`);
}

const postState = JSON.parse(postRes.text)[0];
const zeroCommittedMutations =
  postState.ledger_total === 190 &&
  postState.classified_test_users === 0 &&
  postState.classified_real_users === 0 &&
  postState.unclassified_unknown_users === 38 &&
  postState.data_scopes_count === 2 &&
  postState.data_scope_memberships_count === 0 &&
  postState.enrolment_has_scope_id === false;

if (!zeroCommittedMutations) {
  throw new Error(`CRITICAL: Unexpected QA state after rollback: ${JSON.stringify(postState)}`);
}

if (!simulationReport) {
  console.error("Rollback simulation did not return structured ROLLBACK_ONLY_REPORT; raw HTTP", simResponse.status, simResponse.text.slice(0, 1500));
  process.exitCode = 1;
} else {
  console.log(
    JSON.stringify(
      {
        mode: "ROLLBACK_ONLY_SIMULATION",
        qaRef: QA_PROJECT_REF,
        zeroCommittedMutations,
        postState,
        simulationReport,
      },
      null,
      2,
    ),
  );
}
