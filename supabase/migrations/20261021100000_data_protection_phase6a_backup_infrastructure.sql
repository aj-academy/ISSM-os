-- Data Protection Phase 6A — Automated backup infrastructure foundation.
-- Review-only. Does NOT run backups. Does NOT enable schedules.
-- Does NOT authorize physical purge. Does NOT activate Gate A/B or retention.
-- Compatible after Phase 5C (20261020200000). Independent of Gate A/B for schema.

-- ---------------------------------------------------------------------------
-- Backup jobs (metadata only — no ciphertext, no keys)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_backup_jobs (
  id uuid primary key default gen_random_uuid(),
  backup_type text not null
    check (backup_type in ('DATABASE', 'STORAGE_OBJECTS', 'COMBINED')),
  status text not null
    check (status in ('PENDING', 'RUNNING', 'VERIFYING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  idempotency_key text not null,
  key_version text null,
  offsite_provider text not null default 'NOT_CONFIGURED'
    check (offsite_provider in (
      'NOT_CONFIGURED', 'LOCAL_STAGING', 'S3_COMPATIBLE', 'GOOGLE_DRIVE'
    )),
  offsite_verified boolean null,
  restore_readiness text not null default 'NOT_CONFIGURED'
    check (restore_readiness in ('READY', 'NOT_READY', 'UNKNOWN', 'NOT_CONFIGURED')),
  error_class text null,
  error_message text null,
  manifest_sha256 text null,
  coverage_notes text[] not null default '{}'::text[],
  artifact_count integer not null default 0 check (artifact_count >= 0),
  requested_by_user_id uuid null references public.users (id) on delete set null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_backup_jobs_idempotency_unique unique (idempotency_key)
);

create index if not exists data_protection_backup_jobs_status_created_idx
  on public.data_protection_backup_jobs (status, created_at desc);

create table if not exists public.data_protection_backup_artifacts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.data_protection_backup_jobs (id) on delete restrict,
  artifact_name text not null,
  content_sha256 text not null,
  byte_length bigint not null check (byte_length >= 0),
  remote_path text null,
  coverage_level text not null default 'PARTIAL'
    check (coverage_level in ('FULL', 'PARTIAL', 'UNSUPPORTED')),
  created_at timestamptz not null default now(),
  constraint data_protection_backup_artifacts_job_name_unique unique (job_id, artifact_name)
);

create index if not exists data_protection_backup_artifacts_job_idx
  on public.data_protection_backup_artifacts (job_id);

alter table public.data_protection_backup_jobs enable row level security;
alter table public.data_protection_backup_jobs force row level security;
alter table public.data_protection_backup_artifacts enable row level security;
alter table public.data_protection_backup_artifacts force row level security;

revoke all on table public.data_protection_backup_jobs
  from public, anon, authenticated, service_role;
revoke all on table public.data_protection_backup_artifacts
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Concurrent job guard (advisory lock helper)
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_try_backup_job_lock(
  p_idempotency_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_idempotency_key, ''))) < 8 then
    raise exception 'DATA_PROTECTION_VALIDATION: idempotency key too short';
  end if;
  return pg_try_advisory_xact_lock(hashtext('dp-backup:' || p_idempotency_key));
end;
$$;

revoke all on function public.data_protection_try_backup_job_lock(text)
  from public, anon, service_role;
grant execute on function public.data_protection_try_backup_job_lock(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- GSA inventory (read-only metadata — never ciphertext / keys)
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
      j.key_version,
      j.offsite_provider,
      j.offsite_verified,
      j.restore_readiness,
      j.error_class,
      j.artifact_count,
      j.coverage_notes,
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
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.list_data_protection_backup_jobs(integer)
  from public, anon, service_role;
grant execute on function public.list_data_protection_backup_jobs(integer)
  to authenticated;

comment on table public.data_protection_backup_jobs is
  'Phase 6A backup job metadata. No keys. No ciphertext. Schedule disabled by default.';
comment on table public.data_protection_backup_artifacts is
  'Phase 6A encrypted artifact inventory metadata only.';
comment on function public.list_data_protection_backup_jobs(integer) is
  'GSA read-only backup inventory. Never returns secrets or plaintext archives.';
