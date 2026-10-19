-- Data Protection Phase 4 Gate B — DB mutation latch + least-privilege EXECUTE path.
--
-- DEPENDS ON Gate A: 20261016190000_data_protection_document_recovery.sql
-- DO NOT APPLY until Gate A is present on the target database.
-- DO NOT ENABLE the latch (leave document_recovery_mutations_enabled = false)
-- until separate owner activation authorization.
--
-- This migration does NOT:
--   - re-GRANT EXECUTE to authenticated / anon / PUBLIC
--   - set ISSM_DOCUMENT_RECOVERY_ENABLED
--   - quarantine or restore any documents
--
-- Ordering:
--   1) Apply Gate A (schema + RPC lockdown)
--   2) Apply this Gate B migration (latch OFF + executor role)
--   3) Deploy app changes that call RPCs via executor-capable server path
--   4) Owner-authorized activation: latch ON + app flag true (separate change)

-- ---------------------------------------------------------------------------
-- Latch (default OFF)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_runtime_flags (
  id integer primary key check (id = 1),
  document_recovery_mutations_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid null
);

insert into public.data_protection_runtime_flags (id, document_recovery_mutations_enabled)
values (1, false)
on conflict (id) do nothing;

revoke all on table public.data_protection_runtime_flags from public, anon, authenticated;
-- Also deny PostgREST service_role table DML from accidental client misuse.
revoke all on table public.data_protection_runtime_flags from service_role;

create or replace function public.data_protection_assert_mutations_enabled()
returns void
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.data_protection_runtime_flags
    where id = 1
      and document_recovery_mutations_enabled is true
  ) then
    raise exception 'DATA_PROTECTION_FORBIDDEN: document recovery mutations disabled (Gate B latch)';
  end if;
end;
$$;

revoke all on function public.data_protection_assert_mutations_enabled()
  from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'issm_document_recovery_executor') then
    create role issm_document_recovery_executor nologin;
  end if;
end;
$$;

grant usage on schema public to issm_document_recovery_executor;

-- Rename Gate A bodies once (idempotent).
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'data_protection_begin_document_quarantine',
        'data_protection_finalize_document_quarantine',
        'data_protection_finalize_document_restore',
        'data_protection_mark_document_recovery_failed'
      )
  loop
    if not exists (
      select 1 from pg_proc p2
      join pg_namespace n2 on n2.oid = p2.pronamespace
      where n2.nspname = 'public'
        and p2.proname = r.proname || '_gate_a_impl'
    ) then
      execute format('alter function %s rename to %I', r.sig, r.proname || '_gate_a_impl');
    end if;
  end loop;
end;
$$;

create or replace function public.data_protection_begin_document_quarantine(
  p_document_id uuid,
  p_quarantine_reason text,
  p_idempotency_key text,
  p_correlation_id text
)
returns public.data_protection_document_recovery
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_document_recovery;
begin
  perform public.data_protection_assert_mutations_enabled();
  select * into v_row
  from public.data_protection_begin_document_quarantine_gate_a_impl(
    p_document_id, p_quarantine_reason, p_idempotency_key, p_correlation_id
  );
  return v_row;
end;
$$;

create or replace function public.data_protection_finalize_document_quarantine(
  p_recovery_id uuid,
  p_recovery_object_path text,
  p_content_checksum_sha256 text,
  p_file_size_bytes bigint,
  p_content_type text,
  p_original_object_etag text,
  p_correlation_id text
)
returns public.data_protection_document_recovery
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_document_recovery;
begin
  perform public.data_protection_assert_mutations_enabled();
  select * into v_row
  from public.data_protection_finalize_document_quarantine_gate_a_impl(
    p_recovery_id, p_recovery_object_path, p_content_checksum_sha256,
    p_file_size_bytes, p_content_type, p_original_object_etag, p_correlation_id
  );
  return v_row;
end;
$$;

create or replace function public.data_protection_finalize_document_restore(
  p_recovery_id uuid,
  p_confirm_document_id uuid,
  p_correlation_id text
)
returns public.data_protection_document_recovery
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_document_recovery;
begin
  perform public.data_protection_assert_mutations_enabled();
  select * into v_row
  from public.data_protection_finalize_document_restore_gate_a_impl(
    p_recovery_id, p_confirm_document_id, p_correlation_id
  );
  return v_row;
end;
$$;

create or replace function public.data_protection_mark_document_recovery_failed(
  p_recovery_id uuid,
  p_failure_code text,
  p_failure_reason text,
  p_needs_reconciliation boolean default false
)
returns public.data_protection_document_recovery
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_document_recovery;
begin
  perform public.data_protection_assert_mutations_enabled();
  select * into v_row
  from public.data_protection_mark_document_recovery_failed_gate_a_impl(
    p_recovery_id, p_failure_code, p_failure_reason, p_needs_reconciliation
  );
  return v_row;
end;
$$;

-- Preserve Gate A surface lockdown; never re-grant to authenticated.
revoke all on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  from public, anon, authenticated, service_role;

grant execute on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  to issm_document_recovery_executor;

revoke all on function public.data_protection_begin_document_quarantine_gate_a_impl(uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_finalize_document_quarantine_gate_a_impl(uuid, text, text, bigint, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_finalize_document_restore_gate_a_impl(uuid, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.data_protection_mark_document_recovery_failed_gate_a_impl(uuid, text, text, boolean)
  from public, anon, authenticated, service_role;

-- Membership for the server DB login is an ops step (not automatic):
--   GRANT issm_document_recovery_executor TO <server_db_role>;
-- Do not grant to authenticated / anon / student / staff roles.
