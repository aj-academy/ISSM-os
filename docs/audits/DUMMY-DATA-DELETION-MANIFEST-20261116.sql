-- ISSM dummy-data deletion manifest — READ-ONLY inventory templates
-- Date: 2026-11-16
-- Branch: feature/issm-data-isolation-student-faculty-20261116
--
-- OWNER CONSTRAINTS:
--   * Do NOT execute DELETE / TRUNCATE / UPDATE against Production from this file.
--   * Counts must be captured from a verified read-only connection.
--   * Ambiguous rows stay untouched until human review.
--   * Never delete a REAL row merely because it references a TEST identity.
--
-- Fill CONFIRMED_DUMMY_COUNT / AMBIGUOUS_COUNT after running the SELECT blocks
-- against an authorized environment. Leave Production deletions for explicit approval.

-- ============================================================================
-- A. Identity provenance candidates (classification aids — not deletion)
-- ============================================================================

-- Synthetic Auth / app users by email convention (CONFIRMED_TEST candidates only when
-- also matched to seed/provision allowlists — email alone is insufficient for delete).
select
  id,
  email,
  full_name,
  status,
  created_at,
  coalesce(data_class, 'UNSET') as data_class
from public.users
where lower(email) like '%@issm.test'
   or lower(email) like '%@issm.example'
order by created_at;

-- users with explicit TEST class (after migration 20261116180000)
select count(*) as confirmed_test_users
from public.users
where data_class = 'TEST';

select count(*) as real_users
from public.users
where coalesce(data_class, 'REAL') = 'REAL'
  and lower(email) not like '%@issm.test';

-- ============================================================================
-- B. Module relationship probes (child graphs — fill RELATED_TABLES)
-- ============================================================================

-- Faculty profiles linked to synthetic users
select fp.id, fp.employee_id, fp.official_email, u.email as user_email, u.data_class
from public.faculty_profiles fp
join public.users u on u.id = fp.user_id
where coalesce(u.data_class, 'REAL') = 'TEST'
   or lower(u.email) like '%@issm.test'
order by fp.created_at;

-- Student profiles linked to synthetic users
select sp.id, sp.register_number, sp.official_email, u.email as user_email, u.data_class
from public.student_profiles sp
join public.users u on u.id = sp.user_id
where coalesce(u.data_class, 'REAL') = 'TEST'
   or lower(u.email) like '%@issm.test'
order by sp.created_at;

-- Placement DEMO_* codes (seed-placement-demo-data)
select id, code, name, created_at
from public.placement_companies
where code like 'DEMO_%'
order by created_at;

select id, code, title, created_at
from public.placement_drives
where code like 'DEMO_%'
order by created_at;

-- Admissions UAT candidates — cross-check against seed scripts / allowlists.
-- `source` is an enum; UAT rows are often identified via seed notes, tags, or creator.
select id, first_name, last_name, email, mobile, source, created_at, created_by
from public.admission_leads
where created_at is not null
order by created_at desc
limit 200;

-- Intake events already marked is_test
select count(*) as intake_is_test_events
from public.admission_integration_intake_events
where is_test is true;

-- ============================================================================
-- C. Manifest worksheet (copy results into the audit markdown)
-- ============================================================================
-- TABLE | RECORD_CLASSIFICATION | CONFIRMED_DUMMY_COUNT | AMBIGUOUS_COUNT
--       | RELATED_TABLES | FOREIGN_KEY_DEPENDENCIES | CASCADE_RISK
--       | STORAGE_OBJECTS | RETENTION_RESTRICTIONS
--       | PROPOSED_DELETION_ORDER | ROLLBACK_STRATEGY
--
-- Proposed deletion order (preview only — DO NOT RUN):
--   1. Communication / queue / job rows for allowlisted TEST entity IDs
--   2. Placement registrations / interviews / offers for DEMO_* drives
--   3. DEMO_* drives / companies
--   4. Admissions UAT leads/applications with verified seed provenance
--   5. Academic enrolments / attendance / marks for allowlisted TEST students
--   6. student_profiles / faculty_profiles for allowlisted TEST user_ids
--   7. user_roles / user_module_access / user_campus_access for those users
--   8. public.users TEST rows (Auth users last, only after FK clear)
--
-- Rollback: restore from verified backup taken immediately before cleanup;
-- keep allowlist CSV + before/after counts with the change ticket.

-- ============================================================================
-- D. Safety: blocked destructive stubs (intentionally invalid)
-- ============================================================================
-- delete from public.users where false; -- never broaden this predicate without owner approval

-- ============================================================================
-- E. Allowlisted verification (still read-only). Counts stay UNKNOWN until a
-- verified Production read. An @issm.test address is not a deletion allowlist.
-- ============================================================================
-- CONFIRMED_DUMMY_COUNT: UNKNOWN
-- AMBIGUOUS_COUNT: UNKNOWN
-- DELETION_EXECUTION: BLOCKED
--
-- Backup before any future approved cleanup:
--   1. Take a verified full database backup and a storage-object inventory.
--   2. Export the explicit UUID allowlist to a ticket attachment.
--   3. Run the before-count query below and store the result with the ticket.
-- Restore: load that backup. Do not reconstruct rows from this file.
--
-- Before/after count for an explicit allowlist. Empty array returns zero rows.
-- select count(*) as allowlisted_users
-- from public.users
-- where id = any(array[]::uuid[])
--   and data_class = 'TEST';
--
-- Retain: audit_logs, payment records, and any row whose data_class is REAL
-- or NULL. Do not delete those by name, email, or creator address.
