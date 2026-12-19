-- Rollback for 20261216141500_admissions_perf_indexes_and_agg_rpcs.sql
-- Safe and non-destructive: drops only the additive RPCs and additive indexes.
-- Application code automatically falls back to indexed queries when RPCs are absent.
-- Run DROP INDEX CONCURRENTLY statements individually outside any transaction block.

DROP FUNCTION IF EXISTS public.admissions_staff_workload_counts_agg(uuid, uuid[], uuid, uuid[], boolean);
DROP FUNCTION IF EXISTS public.admissions_calls_summary_agg(uuid, uuid[], boolean, uuid[], text[], uuid, timestamptz, timestamptz, text, uuid, text);
DROP FUNCTION IF EXISTS public.admissions_calls_summary_agg(uuid, uuid[], boolean, uuid[], text[], uuid, timestamptz, timestamptz, text);
DROP FUNCTION IF EXISTS public.admissions_report_counsellor_agg(uuid, uuid[], uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[]);
DROP FUNCTION IF EXISTS public.admissions_report_source_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid[]);
DROP FUNCTION IF EXISTS public.admissions_report_programme_agg(uuid, uuid, uuid[], boolean, timestamptz, timestamptz, uuid[], text, uuid, uuid[]);

DROP INDEX CONCURRENTLY IF EXISTS public.admission_lead_assignment_events_inst_owner_perf_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.admission_lead_calls_inst_staff_called_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.admission_lead_source_attributions_inst_last_seen_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_active_prog_created_idx;
