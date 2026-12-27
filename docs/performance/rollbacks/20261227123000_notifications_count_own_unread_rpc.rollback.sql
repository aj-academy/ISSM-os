-- Rollback for 20261227123000_notifications_count_own_unread_rpc.sql
-- Application fallback restores the split PostgREST unread counts.

drop function if exists public.notifications_count_own_unread(timestamptz, timestamptz, timestamptz);
