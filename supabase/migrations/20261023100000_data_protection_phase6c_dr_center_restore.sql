-- Data Protection Phase 6C — DR Center restore drills, alerts, recovery workflow.
-- Review-only. Does NOT run backups/restores. Does NOT enable schedules.
-- Does NOT authorize physical purge. Does NOT activate Gate A/B or retention.
-- Extends Phase 6A/6B tables; does not modify Phase 4/5 migrations.

-- ---------------------------------------------------------------------------
-- Restore drill results (metadata only — no ciphertext, no keys)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_restore_drills (
  id uuid primary key default gen_random_uuid(),
  backup_job_id uuid null references public.data_protection_backup_jobs (id) on delete set null,
  status text not null
    check (status in ('PENDING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED')),
  verification_status text not null default 'NOT_VERIFIED'
    check (verification_status in (
      'BACKUP_COMPLETED', 'OFFSITE_VERIFIED', 'RESTORE_TESTED', 'NOT_VERIFIED'
    )),
  duration_ms integer null check (duration_ms is null or duration_ms >= 0),
  database_restored boolean not null default false,
  storage_objects_verified integer not null default 0 check (storage_objects_verified >= 0),
  storage_objects_missing integer not null default 0 check (storage_objects_missing >= 0),
  schema_ok boolean null,
  record_counts_ok boolean null,
  migration_history_ok boolean null,
  error_class text null,
  error_message text null,
  notes text[] not null default '{}'::text[],
  requested_by_user_id uuid null references public.users (id) on delete set null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists data_protection_restore_drills_created_idx
  on public.data_protection_restore_drills (created_at desc);

alter table public.data_protection_restore_drills enable row level security;
alter table public.data_protection_restore_drills force row level security;

revoke all on table public.data_protection_restore_drills
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Backup alerts (dedupe + ack audit; delivery suppressed by default)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_backup_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null
    check (kind in (
      'BACKUP_FAILED',
      'BACKUP_OVERDUE',
      'WORKER_HEARTBEAT_MISSING',
      'STORAGE_COVERAGE_INCOMPLETE',
      'OFFSITE_VERIFICATION_FAILED',
      'RESTORE_DRILL_FAILED',
      'ENCRYPTION_KEY_UNAVAILABLE',
      'ARTIFACT_CORRUPTION',
      'CAPACITY_APPROACHING_LIMIT'
    )),
  severity text not null check (severity in ('INFO', 'WARNING', 'CRITICAL')),
  dedupe_key text not null,
  title text not null,
  message text not null,
  related_job_id uuid null references public.data_protection_backup_jobs (id) on delete set null,
  acknowledged boolean not null default false,
  acknowledged_at timestamptz null,
  acknowledged_by_user_id uuid null references public.users (id) on delete set null,
  delivery_status text not null default 'SUPPRESSED_DEV'
    check (delivery_status in ('SUPPRESSED_DEV', 'QUEUED', 'SENT', 'FAILED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_backup_alerts_dedupe_unique unique (dedupe_key)
);

create index if not exists data_protection_backup_alerts_open_idx
  on public.data_protection_backup_alerts (acknowledged, created_at desc);

alter table public.data_protection_backup_alerts enable row level security;
alter table public.data_protection_backup_alerts force row level security;

revoke all on table public.data_protection_backup_alerts
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Supervised recovery workflow (no automatic production restore)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  status text not null
    check (status in (
      'REQUESTED', 'REVIEWED', 'APPROVED', 'PREPARED',
      'VERIFIED', 'COMPLETED', 'FAILED', 'CANCELLED'
    )),
  scope text not null,
  target_environment text not null default 'LAB'
    check (target_environment in ('LAB', 'PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED')),
  requested_by_user_id uuid null references public.users (id) on delete set null,
  reviewed_by_user_id uuid null references public.users (id) on delete set null,
  approved_by_user_id uuid null references public.users (id) on delete set null,
  separate_authorization_id text null,
  notes text[] not null default '{}'::text[],
  audit jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists data_protection_recovery_requests_status_idx
  on public.data_protection_recovery_requests (status, created_at desc);

alter table public.data_protection_recovery_requests enable row level security;
alter table public.data_protection_recovery_requests force row level security;

revoke all on table public.data_protection_recovery_requests
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- GSA read RPCs (metadata only)
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_restore_drills(
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_items
  from (
    select
      d.id,
      d.backup_job_id,
      d.status,
      d.verification_status,
      d.duration_ms,
      d.database_restored,
      d.storage_objects_verified,
      d.storage_objects_missing,
      d.schema_ok,
      d.record_counts_ok,
      d.migration_history_ok,
      d.error_class,
      d.started_at,
      d.completed_at,
      d.created_at
    from public.data_protection_restore_drills d
    order by d.created_at desc
    limit v_limit
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'items', v_items,
    'physicalPurgeAuthorized', false,
    'phase', '6C'
  );
end;
$$;

revoke all on function public.list_data_protection_restore_drills(integer)
  from public, anon, service_role;
grant execute on function public.list_data_protection_restore_drills(integer)
  to authenticated;

create or replace function public.list_data_protection_backup_alerts(
  p_limit integer default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_items
  from (
    select
      a.id,
      a.kind,
      a.severity,
      a.dedupe_key,
      a.title,
      a.message,
      a.related_job_id,
      a.acknowledged,
      a.acknowledged_at,
      a.delivery_status,
      a.created_at
    from public.data_protection_backup_alerts a
    order by a.created_at desc
    limit v_limit
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'items', v_items,
    'liveNotificationsEnabled', false,
    'phase', '6C'
  );
end;
$$;

revoke all on function public.list_data_protection_backup_alerts(integer)
  from public, anon, service_role;
grant execute on function public.list_data_protection_backup_alerts(integer)
  to authenticated;

comment on table public.data_protection_restore_drills is
  'Phase 6C restore drill metadata. RESTORE_TESTED only after actual recovery. No keys/ciphertext.';
comment on table public.data_protection_backup_alerts is
  'Phase 6C backup alerts. Delivery suppressed by default. No secrets.';
comment on table public.data_protection_recovery_requests is
  'Phase 6C supervised recovery workflow. No automatic production restore.';
