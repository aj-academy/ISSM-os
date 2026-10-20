-- Data Protection Phase 6B — Backup worker inventory extensions.
-- Review-only. Does NOT run backups. Does NOT enable schedules.
-- Does NOT authorize physical purge. Does NOT activate Gate A/B or retention.
-- Extends Phase 6A tables; does not modify Phase 4/5 migrations.

-- ---------------------------------------------------------------------------
-- Extended job metadata (verification statuses are distinct — never conflate)
-- ---------------------------------------------------------------------------
alter table public.data_protection_backup_jobs
  add column if not exists pipeline_phase text null
    check (
      pipeline_phase is null
      or pipeline_phase in (
        'START', 'PREFLIGHT', 'DATABASE_EXPORT', 'STORAGE_EXPORT',
        'ENCRYPT', 'VERIFY', 'STAGE', 'UPLOAD', 'REMOTE_VERIFY',
        'COMPLETE', 'FAILED'
      )
    );

alter table public.data_protection_backup_jobs
  add column if not exists verification_status text not null default 'NOT_VERIFIED'
    check (
      verification_status in (
        'BACKUP_COMPLETED', 'OFFSITE_VERIFIED', 'RESTORE_TESTED', 'NOT_VERIFIED'
      )
    );

alter table public.data_protection_backup_jobs
  add column if not exists duration_ms integer null check (duration_ms is null or duration_ms >= 0);

alter table public.data_protection_backup_jobs
  add column if not exists encrypted_bytes_total bigint not null default 0
    check (encrypted_bytes_total >= 0);

alter table public.data_protection_backup_jobs
  add column if not exists database_export_status text not null default 'NOT_RUN'
    check (
      database_export_status in ('OK', 'SKIPPED', 'FAILED', 'NOT_RUN')
    );

alter table public.data_protection_backup_jobs
  add column if not exists storage_export_status text not null default 'NOT_RUN'
    check (
      storage_export_status in ('OK', 'SKIPPED', 'FAILED', 'NOT_RUN', 'PARTIAL')
    );

alter table public.data_protection_backup_jobs
  add column if not exists storage_coverage_notes text[] not null default '{}'::text[];

alter table public.data_protection_backup_jobs
  add column if not exists last_verified_at timestamptz null;

alter table public.data_protection_backup_jobs
  add column if not exists worker_id text null;

alter table public.data_protection_backup_jobs
  add column if not exists worker_heartbeat_at timestamptz null;

alter table public.data_protection_backup_jobs
  add column if not exists failure_classification text null;

-- ---------------------------------------------------------------------------
-- Worker heartbeat table (metadata only)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_backup_worker_heartbeats (
  worker_id text primary key,
  current_job_id uuid null references public.data_protection_backup_jobs (id) on delete set null,
  pipeline_phase text null,
  last_beat_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.data_protection_backup_worker_heartbeats enable row level security;
alter table public.data_protection_backup_worker_heartbeats force row level security;

revoke all on table public.data_protection_backup_worker_heartbeats
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- GSA inventory — extend list to include Phase 6B fields
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_backup_jobs(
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
      j.id,
      j.backup_type,
      j.status,
      j.pipeline_phase,
      j.verification_status,
      j.key_version,
      j.offsite_provider,
      j.offsite_verified,
      j.restore_readiness,
      j.error_class,
      j.failure_classification,
      j.artifact_count,
      j.encrypted_bytes_total,
      j.database_export_status,
      j.storage_export_status,
      j.storage_coverage_notes,
      j.coverage_notes,
      j.duration_ms,
      j.last_verified_at,
      j.worker_id,
      j.worker_heartbeat_at,
      j.started_at,
      j.completed_at,
      j.created_at
    from public.data_protection_backup_jobs j
    order by j.created_at desc
    limit v_limit
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'items', v_items,
    'physicalPurgeAuthorized', false,
    'phase', '6B'
  );
end;
$$;

revoke all on function public.list_data_protection_backup_jobs(integer)
  from public, anon, service_role;
grant execute on function public.list_data_protection_backup_jobs(integer)
  to authenticated;

comment on table public.data_protection_backup_worker_heartbeats is
  'Phase 6B worker heartbeat metadata. No secrets. Schedule disabled by default.';
comment on column public.data_protection_backup_jobs.verification_status is
  'Distinct from job status: BACKUP_COMPLETED ≠ OFFSITE_VERIFIED ≠ RESTORE_TESTED.';
