-- Gate B latch bootstrap (ISOLATED HARNESS / DESIGN ONLY)
-- NOT FOR PRODUCTION APPLY without separate owner authorization.
--
-- Dual control model:
--   1) DB latch document_recovery_mutations_enabled (default false)
--   2) App flag ISSM_DOCUMENT_RECOVERY_ENABLED (process-local)
-- Mutating RPCs must also remain ungranted to PUBLIC/anon/authenticated;
-- EXECUTE is granted only to issm_document_recovery_executor (server path).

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
-- Owner/superuser retains access for controlled activation migrations/admin paths.

create or replace function public.data_protection_assert_mutations_enabled()
returns void
language plpgsql
stable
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

revoke all on function public.data_protection_assert_mutations_enabled() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'issm_document_recovery_executor') then
    create role issm_document_recovery_executor nologin;
  end if;
end;
$$;

grant issm_document_recovery_executor to postgres;
grant usage on schema public to issm_document_recovery_executor;

-- Rename Gate A implementations once, then wrap with latch assert.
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
      and p.proname not like '%_gate_a_impl'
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

-- Wrappers preserve original signatures and SECURITY DEFINER body via call-through.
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

-- Least privilege: never re-grant to authenticated/anon/public.
revoke all on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  from public, anon, authenticated;

grant execute on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  to issm_document_recovery_executor;
grant execute on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  to issm_document_recovery_executor;

-- Impls callable only from wrappers (same server role / owner).
revoke all on function public.data_protection_begin_document_quarantine_gate_a_impl(uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_finalize_document_quarantine_gate_a_impl(uuid, text, text, bigint, text, text, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_finalize_document_restore_gate_a_impl(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.data_protection_mark_document_recovery_failed_gate_a_impl(uuid, text, text, boolean)
  from public, anon, authenticated;
