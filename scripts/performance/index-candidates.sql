-- ISSM OS — candidate indexes for application-wide performance (NOT APPLIED).
-- Evidence-gated: run EXPLAIN (ANALYZE, BUFFERS) on QA/local before promoting any statement.
-- Do not execute against Production or shared QA without separate approval.
-- Rollback: DROP INDEX CONCURRENTLY IF EXISTS <name>;

-- 1) Admissions list desks (institution + status + created_at ordering)
-- Observed predicates: institution_id, status filters, created_at DESC pages.
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_admission_applications_inst_status_created
--   ON public.admission_applications (institution_id, status, created_at DESC);

-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_admission_leads_inst_status_created
--   ON public.admission_leads (institution_id, status, created_at DESC);

-- 2) Admissions staff membership lookups (login + requireAdmissionsUser)
-- Observed predicates: user_id + status = ACTIVE (+ institution_id).
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_admissions_staff_memberships_user_status
--   ON public.admissions_staff_memberships (user_id, status)
--   WHERE status = 'ACTIVE';

-- 3) Placement student dataset / eligibility snapshots
-- Observed predicates: institution_id + drive_id / student_id joins.
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_placement_eligibility_snapshots_drive_student
--   ON public.placement_eligibility_snapshots (drive_id, student_id);

-- 4) Academics attendance / assessment report soft-cap paths
-- Observed predicates: section_id + session_date / assessment_id.
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_sessions_section_date
--   ON public.academic_attendance_sessions (section_id, session_date DESC);

-- Notes:
-- - Prefer partial indexes matching ACTIVE / open statuses when selectivity is high.
-- - Measure RLS policy cost separately; indexes alone may not fix authz overhead.
-- - Avoid duplicate indexes that already cover the leftmost columns.
