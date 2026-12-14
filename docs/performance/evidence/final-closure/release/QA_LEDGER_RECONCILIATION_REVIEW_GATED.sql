-- =============================================================================
-- QA LEDGER RECONCILIATION — REVIEW-GATED DIAGNOSTICS ONLY
-- Developer: NIKHILESH
-- Date: 2026-12-12
--
-- CONTEXT:
--   QA applied permanent Academics DDL via Supabase SQL Editor from
--   ISSM_ACADEMICS_PERMANENT_QA_INSTALL.sql (and possibly full
--   DOCUMENT_COMPLIANCE_FORWARD.sql) WITHOUT inserting rows into
--   supabase_migrations.schema_migrations for:
--     - 20261212160000_academics_p0_security_functions.sql
--     - 20261212161000_academics_student_own_enrolment_scope_guard.sql
--     - 20261212162000_academics_document_compliance_ensure.sql
--   QA may also lack ledger rows for historical E4 compliance if compliance
--   was installed only via SQL Editor (20261023090000 / 91500 / 93000).
--
-- THIS SCRIPT:
--   - SELECT diagnostics only (object presence + ledger presence).
--   - Does NOT INSERT, UPDATE, or DELETE schema_migrations rows.
--   - Ledger registration requires separate explicit authorization from
--     ChatGPT / DB Owner after comparing live definitions to repository SQL.
--
-- DO NOT run against Production unless explicitly authorized for read-only audit.
-- =============================================================================

-- Migration ledger versions (expected for Production path vs QA SQL Editor path)
select
  version,
  name,
  version in (
    '20261023090000',
    '20261023091500',
    '20261023093000',
    '20261212160000',
    '20261212161000',
    '20261212162000'
  ) as is_academics_release_target
from supabase_migrations.schema_migrations
where version in (
  '20261023090000',
  '20261023091500',
  '20261023093000',
  '20261212160000',
  '20261212161000',
  '20261212162000'
)
order by version;

select
  v.version,
  v.purpose,
  (m.version is not null) as ledger_row_present
from (
  values
    ('20261023090000', 'E4 document compliance tables/RPCs/storage'),
    ('20261023091500', 'compliance match helper row_security off'),
    ('20261023093000', 'compliance helper execute grants'),
    ('20261212160000', 'P0 security function hardening'),
    ('20261212161000', 'student own-enrolment scope guard'),
    ('20261212162000', 'document compliance ensure (scope_guard delta)')
) as v(version, purpose)
left join supabase_migrations.schema_migrations m using (version)
order by v.version;

-- P0 security functions (8 targets)
select
  sig.expected_signature,
  to_regprocedure(sig.expected_signature) is not null as function_present
from (
  values
    ('public.notification_caller_can_manage_assignments(uuid[])'),
    ('public.notification_assignment_recipients(uuid)'),
    ('public.academic_attendance_can_staff_access_session(uuid)'),
    ('public.academic_attendance_can_mark_draft_session(uuid)'),
    ('public.faculty_has_subject_assignment_for_date(uuid,uuid,uuid,uuid,uuid,date)'),
    ('public.academic_assessment_require_mutate_auth(uuid,uuid,uuid,uuid,uuid,date,boolean)'),
    ('public.academic_marks_lock_completed_assessment(uuid)'),
    ('public.academic_documents_coordinator_can_access_owner(text,uuid)')
) as sig(expected_signature)
order by sig.expected_signature;

-- Student own-enrolment correction
select
  to_regprocedure('public.student_can_select_own_enrolment(uuid,uuid,uuid,uuid)') is not null
    as student_can_select_own_enrolment_present,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard_select'
      and permissive = 'RESTRICTIVE'
  ) as scope_guard_select_present,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'student_academic_enrolments'
      and policyname = 'student_academic_enrolments_scope_guard'
  ) as legacy_for_all_guard_present;

-- Document compliance core + ensure delta
select
  to_regclass('public.academic_document_requirements') is not null as requirements_table_present,
  to_regclass('public.academic_document_submissions') is not null as submissions_table_present,
  to_regclass('public.academic_document_review_events') is not null as review_events_table_present,
  to_regprocedure('public.academic_documents_storage_can_access(text)') is not null
    as storage_can_access_present,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_document_submissions'
      and policyname = 'academic_document_submissions_scope_guard'
      and permissive = 'RESTRICTIVE'
  ) as submissions_scope_guard_present;

-- QA-only permanent install artifacts (must NOT be inferred from migrations)
select
  exists (
    select 1 from public.data_scope_memberships
    where scope_id = 'd07dacda-7652-44d6-bcb8-7f02320db5dc'
  ) as qa_benchmark_scope_memberships_may_exist,
  exists (
    select 1 from public.faculty_assignments
    where id in (
      '20261211-0001-4000-8000-000000000001',
      '20261211-0002-4000-8000-000000000002'
    )
  ) as qa_dual_faculty_assignments_may_exist;