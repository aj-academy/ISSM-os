-- =============================================================================
-- ISSM-OS — QA BASELINE READ-ONLY VERIFICATION (safe; no writes)
-- Developer: NIKHILESH | QA: wfjfqrhrvfxhtehipnwv | Production FORBIDDEN
-- Expected:
--   memberships >= 3208
--   faculty_assignments TOTAL = 33
--   faculty_assignments ACTIVE = 31
--   enrolments ACTIVE = 3007
-- Function checksums (either accepted):
--   by_proname: 01e690051d46f55038fb8cc69cddfd2f
--   by_signature: ecd26638523185a179f68cc5e4b01497
-- Migration ledger: supabase_migrations.schema_migrations
--   expected: 3e0b019748a62932aa39e04f1384f67f
--   (updated 2026-12-11 after Admissions installs; preserve these versions)
--     20261211115628
--     20261211134359
--     20261211140257
-- =============================================================================

select
  (select count(*) from public.data_scope_memberships) as memberships_total,
  (select count(*) from public.faculty_assignments) as faculty_assignments_total,
  (select count(*) from public.faculty_assignments where status = 'ACTIVE') as faculty_assignments_active,
  (select count(*) from public.student_academic_enrolments where status = 'ACTIVE') as enrolments_active,
  (select count(*) from public.data_scope_memberships
     where scope_id = 'd07dacda-7652-44d6-bcb8-7f02320db5dc'
       and user_id in (
         '05075f02-b8f7-4775-81fb-e0adf9ae2177',
         '67a379d7-47c5-46ad-9e48-a64ae7ed2038',
         'd9869427-a3be-4bd9-8d75-e02e11ce2c3a',
         '3a9eaf1c-09aa-4c0a-9342-abe2d4f47dd2',
         '890d911f-712f-466b-a53e-96bfc64ef1c1'
       )) as target_benchmark_memberships,
  (select count(*) from public.faculty_assignments
     where id in (
       '20261211-0001-4000-8000-000000000001',
       '20261211-0002-4000-8000-000000000002'
     )) as dual_faculty_assignment_rows,
  (to_regclass('public.academic_document_requirements') is not null) as document_requirements_exists,
  (to_regclass('public.academic_document_submissions') is not null) as document_submissions_exists,
  (to_regprocedure(
     'public.save_timetable_slot_with_faculty_assignment(uuid,uuid,uuid,smallint,date,time without time zone,time without time zone,date,date,boolean,text)'
   ) is not null) as atomic_rpc_exists;

select
  p.proname,
  p.oid::regprocedure::text as signature,
  md5(pg_get_functiondef(p.oid)) as def_md5,
  p.proowner::regrole::text as owner,
  coalesce(array_to_string(p.proacl, ', '), '<DEFAULT>') as acl
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'notification_caller_can_manage_assignments',
    'notification_assignment_recipients',
    'academic_attendance_can_staff_access_session',
    'academic_attendance_can_mark_draft_session',
    'faculty_has_subject_assignment_for_date',
    'academic_assessment_require_mutate_auth',
    'academic_marks_lock_completed_assessment',
    'academic_documents_coordinator_can_access_owner'
  )
order by p.proname;

select
  md5(string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname)) as fn_checksum_by_proname,
  md5(string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text)) as fn_checksum_by_signature
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'notification_caller_can_manage_assignments',
    'notification_assignment_recipients',
    'academic_attendance_can_staff_access_session',
    'academic_attendance_can_mark_draft_session',
    'faculty_has_subject_assignment_for_date',
    'academic_assessment_require_mutate_auth',
    'academic_marks_lock_completed_assessment',
    'academic_documents_coordinator_can_access_owner'
  );

-- Preserve / confirm newly installed Admissions migrations (read-only presence check)
select
  version,
  coalesce(name, '') as name
from supabase_migrations.schema_migrations
where version in (
  '20261211115628',
  '20261211134359',
  '20261211140257'
)
order by version;

-- Dynamic migration ledger checksum (must match expected above)
select md5(string_agg(version || ':' || coalesce(name, ''), ',' order by version)) as migration_ledger_checksum
from supabase_migrations.schema_migrations;
