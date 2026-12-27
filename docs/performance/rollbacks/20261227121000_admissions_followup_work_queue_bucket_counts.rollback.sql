-- Rollback for 20261227121000_admissions_followup_work_queue_bucket_counts.sql
-- Restore countFollowupsForWorkQueue() in application code after dropping the RPC.

drop function if exists public.admissions_count_followup_work_queue_buckets(
  text, uuid, uuid, timestamptz, timestamptz, timestamptz, uuid[]
);
