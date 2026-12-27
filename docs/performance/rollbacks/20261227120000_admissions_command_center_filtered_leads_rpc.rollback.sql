-- Rollback for 20261227120000_admissions_command_center_filtered_leads_rpc.sql
-- Restores the previous Command Center OFFSET page fetch after the application
-- commit is reverted. Do not run against Production without approval.

drop function if exists public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean, integer, timestamptz, uuid
);
drop function if exists public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean
);
