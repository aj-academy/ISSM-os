-- Periodic monitoring stills + cleanup ledger for Assessment Center V2.
-- Additive to 20261030120000. Do not apply to production without approval.
-- Physical Storage deletion is gated in application code by an explicit retention flag.

alter table public.admission_met_tests
  add column if not exists snapshot_interval_minutes integer not null default 3;

alter table public.admission_met_tests
  drop constraint if exists admission_met_tests_snapshot_interval_check;
alter table public.admission_met_tests
  add constraint admission_met_tests_snapshot_interval_check check (
    snapshot_interval_minutes in (1, 2, 3, 5)
  );

comment on column public.admission_met_tests.snapshot_interval_minutes is
  'Native camera-required assessments only. Minutes between still captures after consent and start. Default 3. HTML stays unsupported.';

alter table public.admission_met_monitoring_events
  drop constraint if exists admission_met_monitoring_events_type_check;
alter table public.admission_met_monitoring_events
  add constraint admission_met_monitoring_events_type_check check (
    event_type in (
      'CAMERA_GRANTED',
      'CAMERA_DENIED',
      'CAMERA_DISCONNECTED',
      'TAB_HIDDEN',
      'WINDOW_BLUR',
      'FULLSCREEN_EXIT',
      'CONNECTION_LOST',
      'ATTEMPT_RESUMED',
      'SNAPSHOT_CAPTURED',
      'SNAPSHOT_UPLOAD_FAILED'
    )
  );

create table if not exists public.admission_met_monitoring_cleanup_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'RUNNING',
  scanned_count integer not null default 0,
  deleted_object_count integer not null default 0,
  marked_purged_count integer not null default 0,
  failed_count integer not null default 0,
  skipped_reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint admission_met_monitoring_cleanup_runs_status_check check (
    status in ('RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED')
  )
);

alter table public.admission_met_monitoring_cleanup_runs enable row level security;
alter table public.admission_met_monitoring_cleanup_runs force row level security;
revoke all on table public.admission_met_monitoring_cleanup_runs from public, anon, authenticated;

create policy admission_met_monitoring_cleanup_runs_admin_select
  on public.admission_met_monitoring_cleanup_runs
  for select
  to authenticated
  using (public.is_admissions_module_admin() or public.is_admissions_lead_ops_manager());

grant select on table public.admission_met_monitoring_cleanup_runs to authenticated;
grant select, insert, update, delete on table public.admission_met_monitoring_cleanup_runs to service_role;

comment on table public.admission_met_monitoring_cleanup_runs is
  'Outcomes of the monitoring snapshot physical-deletion worker. Academic records and access audits are never deleted by this process.';

-- Soft-mark rows that have passed retention. Physical Storage delete stays in the worker.
create or replace function public.admissions_list_expired_monitoring_snapshots(p_limit integer default 100)
returns table (
  snapshot_id uuid,
  institution_id uuid,
  attempt_id uuid,
  storage_bucket text,
  storage_object_key text,
  expires_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    snapshot_row.id,
    snapshot_row.institution_id,
    snapshot_row.attempt_id,
    snapshot_row.storage_bucket,
    snapshot_row.storage_object_key,
    snapshot_row.expires_at
  from public.admission_met_monitoring_snapshots snapshot_row
  where snapshot_row.purged_at is null
    and snapshot_row.expires_at <= now()
  order by snapshot_row.expires_at, snapshot_row.id
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

revoke all on function public.admissions_list_expired_monitoring_snapshots(integer)
  from public, anon, authenticated;
grant execute on function public.admissions_list_expired_monitoring_snapshots(integer)
  to service_role;

create or replace function public.admissions_mark_monitoring_snapshot_purged(p_snapshot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_met_monitoring_snapshots
  set purged_at = coalesce(purged_at, now())
  where id = p_snapshot_id
    and expires_at <= now();
  return found;
end;
$$;

revoke all on function public.admissions_mark_monitoring_snapshot_purged(uuid)
  from public, anon, authenticated;
grant execute on function public.admissions_mark_monitoring_snapshot_purged(uuid)
  to service_role;
