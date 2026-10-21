
\set ON_ERROR_STOP on
-- WAVE 1 GATE A APPLY ARTIFACT — DO NOT RUN until owner authorizes.
-- If history_fp or applied_count drifts from snapshot-binding.json, STOP.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
set local idle_in_transaction_session_timeout = '180s';
lock table supabase_migrations.schema_migrations in share row exclusive mode;
create temp table issm_expect(history_fp text) on commit drop;
insert into issm_expect(history_fp) values ('c93619501bf0c2cb5b0545e611043ae951a0a2d10119f0dc75988ce96a631608');
do $issm_guard_20261016190000$
declare
  v_count integer;
  v_fp text;
  v_dup integer;
begin
  select history_fp into v_fp from issm_expect;
  if v_fp is distinct from (select encode(extensions.digest(convert_to(coalesce(string_agg(
  version || chr(1) || coalesce(name, '') || chr(1) || coalesce(created_by, '') || chr(1) ||
  coalesce(idempotency_key, '') || chr(1) ||
  coalesce(encode(extensions.digest(convert_to(replace(coalesce(statements[1], ''), E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex'), '') || chr(1) ||
  coalesce(cardinality(statements)::text, '') || chr(1) ||
  coalesce(cardinality(rollback)::text, '')
, chr(10) order by version), ''), 'UTF8'), 'sha256'), 'hex')
from supabase_migrations.schema_migrations) then
    raise exception 'fingerprint_drift';
  end if;
  select count(*) into v_count from supabase_migrations.schema_migrations;
  if v_count <> 158 then
    raise exception 'history_count_mismatch expected=158 actual=%', v_count;
  end if;
  select count(*) into v_dup
  from (
    select version from supabase_migrations.schema_migrations group by version having count(*) > 1
  ) d;
  if v_dup <> 0 then raise exception 'duplicate_versions'; end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261016190000') then
    raise exception 'version_exists';
  end if;
  if to_regclass('public.admission_application_documents') is null then
    raise exception 'missing_admission_application_documents';
  end if;
  if to_regclass('public.institutions') is null or to_regclass('public.users') is null then
    raise exception 'missing_core_refs';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_canonical_global_super_admin'
  ) then
    raise exception 'missing_is_canonical_global_super_admin';
  end if;
  if to_regclass('public.data_protection_document_recovery') is not null then
    raise exception 'document_recovery_already_present';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'admission_application_documents'
      and column_name = 'quarantined_at'
  ) then
    raise exception 'quarantined_at_already_present';
  end if;
end
$issm_guard_20261016190000$;
-- Data Protection Phase 4: document quarantine & recovery (Admissions OTHER only).
-- Does not purge Storage originals. Does not grant legacy SUPER_ADMIN recovery powers.
-- Quarantine bucket is private; authenticated clients have no Storage policies on it.
--
-- Gate A (schema install): mutating RPCs are created but EXECUTE is revoked from
-- PUBLIC / anon / authenticated so PostgREST JWTs cannot invoke them while the
-- app feature flag is off. Gate B must add a DB-enforced activation latch and
-- a least-privilege EXECUTE path before operational recovery is enabled.
-- See scripts/data-protection/PHASE4_GATE_B_ACTIVATION.md.

-- ---------------------------------------------------------------------------
-- Soft-hide columns on admission application documents
-- ---------------------------------------------------------------------------
alter table public.admission_application_documents
  add column if not exists quarantined_at timestamptz,
  add column if not exists quarantine_recovery_id uuid;

comment on column public.admission_application_documents.quarantined_at is
  'When set, document is unavailable in normal Admissions views. Original Storage object is retained.';
comment on column public.admission_application_documents.quarantine_recovery_id is
  'Active recovery operation id while quarantined.';

create index if not exists admission_application_documents_quarantined_idx
  on public.admission_application_documents (institution_id, quarantined_at)
  where quarantined_at is not null;

-- ---------------------------------------------------------------------------
-- Private quarantine bucket (reviewable config only — not applied to prod here)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'document-recovery-quarantine',
  'document-recovery-quarantine',
  false,
  26214400,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No authenticated Storage policies: service-role server operations only.
drop policy if exists document_recovery_quarantine_select on storage.objects;
drop policy if exists document_recovery_quarantine_insert on storage.objects;
drop policy if exists document_recovery_quarantine_update on storage.objects;
drop policy if exists document_recovery_quarantine_delete on storage.objects;

-- ---------------------------------------------------------------------------
-- Recovery metadata
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_document_recovery (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  campus_id uuid references public.campuses (id) on delete restrict,
  entity_type text not null,
  module text not null,
  document_category text not null,
  original_document_id uuid not null,
  application_id uuid,
  document_type_id uuid,
  original_bucket text not null,
  original_object_path text not null,
  recovery_bucket text not null default 'document-recovery-quarantine',
  recovery_object_path text,
  original_object_etag text,
  file_size_bytes bigint,
  content_type text,
  content_checksum_sha256 text,
  operation_status text not null default 'PENDING',
  quarantine_reason text not null,
  eligibility text not null default 'ELIGIBLE',
  initiated_by uuid not null references public.users (id) on delete restrict,
  initiated_at timestamptz not null default now(),
  restored_by uuid references public.users (id) on delete restrict,
  restored_at timestamptz,
  failure_code text,
  failure_reason text,
  idempotency_key text not null,
  correlation_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_doc_recovery_entity_type_check check (
    entity_type = 'ADMISSIONS_APPLICATION_DOCUMENT'
  ),
  constraint data_protection_doc_recovery_module_check check (
    module = 'ADMISSIONS'
  ),
  constraint data_protection_doc_recovery_category_check check (
    document_category = 'OTHER'
  ),
  constraint data_protection_doc_recovery_bucket_check check (
    original_bucket = 'admission-documents'
    and recovery_bucket = 'document-recovery-quarantine'
  ),
  constraint data_protection_doc_recovery_status_check check (
    operation_status in (
      'PENDING',
      'COPYING',
      'QUARANTINED',
      'RESTORING',
      'RESTORED',
      'FAILED',
      'NEEDS_RECONCILIATION'
    )
  ),
  constraint data_protection_doc_recovery_eligibility_check check (
    eligibility in ('ELIGIBLE', 'CONFLICT', 'PROTECTED', 'UNSUPPORTED', 'INELIGIBLE')
  ),
  constraint data_protection_doc_recovery_reason_not_blank check (
    length(btrim(quarantine_reason)) >= 10
  ),
  constraint data_protection_doc_recovery_idempotency_unique unique (idempotency_key),
  constraint data_protection_doc_recovery_correlation_not_blank check (
    length(btrim(correlation_id)) >= 8
  ),
  constraint data_protection_doc_recovery_paths_not_blank check (
    length(btrim(original_object_path)) > 0
    and (recovery_object_path is null or length(btrim(recovery_object_path)) > 0)
  )
);

comment on table public.data_protection_document_recovery is
  'Phase 4 document quarantine/recovery operations. Metadata only — never stores signed URLs or file bytes.';

create index if not exists data_protection_doc_recovery_institution_status_idx
  on public.data_protection_document_recovery (institution_id, operation_status, initiated_at desc);
create index if not exists data_protection_doc_recovery_document_idx
  on public.data_protection_document_recovery (original_document_id, initiated_at desc);
create index if not exists data_protection_doc_recovery_status_idx
  on public.data_protection_document_recovery (operation_status, initiated_at desc);

alter table public.data_protection_document_recovery
  add constraint data_protection_doc_recovery_document_fkey
  foreign key (original_document_id)
  references public.admission_application_documents (id)
  on delete restrict;

alter table public.admission_application_documents
  add constraint admission_application_documents_quarantine_recovery_fkey
  foreign key (quarantine_recovery_id)
  references public.data_protection_document_recovery (id)
  on delete restrict;

create or replace function public.data_protection_document_recovery_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.data_protection_document_recovery_set_updated_at()
  from public, anon, authenticated;

drop trigger if exists data_protection_document_recovery_set_updated_at
  on public.data_protection_document_recovery;
create trigger data_protection_document_recovery_set_updated_at
before update on public.data_protection_document_recovery
for each row execute function public.data_protection_document_recovery_set_updated_at();

alter table public.data_protection_document_recovery enable row level security;
alter table public.data_protection_document_recovery force row level security;
revoke all on table public.data_protection_document_recovery
  from public, anon, authenticated;

-- GSA may select recovery metadata. Mutations go through SECURITY DEFINER RPCs.
grant select on table public.data_protection_document_recovery to authenticated;

create policy data_protection_doc_recovery_select_gsa
  on public.data_protection_document_recovery
  for select to authenticated
  using (public.is_canonical_global_super_admin());

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------
-- Drop prior signature if an earlier draft of this migration was applied in a disposable DB.
drop function if exists public.data_protection_write_document_audit(uuid, uuid, text, uuid, jsonb, text, text);
create or replace function public.data_protection_write_document_audit(
  p_institution_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_action text,
  p_entity_id uuid,
  p_after jsonb,
  p_reason text,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(nullif(btrim(p_actor_role), ''), 'UNKNOWN');
begin
  -- Never attribute staff actions to GLOBAL_SUPER_ADMIN.
  if v_role = 'GLOBAL_SUPER_ADMIN' and not public.is_canonical_global_super_admin() then
    v_role := 'ADMISSIONS_STAFF';
  end if;

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_json,
    reason,
    request_id,
    metadata
  ) values (
    p_institution_id,
    p_actor_user_id,
    v_role,
    p_action,
    'DATA_PROTECTION_DOCUMENT_RECOVERY',
    p_entity_id,
    coalesce(p_after, '{}'::jsonb),
    p_reason,
    p_request_id,
    jsonb_build_object('module', 'DATA_PROTECTION', 'phase', 4)
  );
exception
  when others then
    raise;
end;
$$;

revoke all on function public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Finalize quarantine metadata (after verified Storage copy)
-- ---------------------------------------------------------------------------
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  if not public.is_canonical_global_super_admin() then
    if v_actor <> v_row.initiated_by then
      raise exception 'DATA_PROTECTION_FORBIDDEN: only the initiating actor may finalize quarantine';
    end if;
    if not public.is_admissions_documents_uploader() then
      raise exception 'DATA_PROTECTION_FORBIDDEN: admissions document uploader required';
    end if;
  end if;

  if v_row.operation_status = 'QUARANTINED'
     and v_row.recovery_object_path is not distinct from p_recovery_object_path
     and v_row.content_checksum_sha256 is not distinct from p_content_checksum_sha256 then
    return v_row;
  end if;

  if v_row.operation_status not in ('PENDING', 'COPYING', 'NEEDS_RECONCILIATION') then
    raise exception 'DATA_PROTECTION_CONFLICT: recovery status % cannot finalize quarantine',
      v_row.operation_status;
  end if;

  if p_recovery_object_path is null or length(btrim(p_recovery_object_path)) = 0 then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery object path required';
  end if;
  if p_content_checksum_sha256 is null or length(btrim(p_content_checksum_sha256)) < 32 then
    raise exception 'DATA_PROTECTION_VALIDATION: checksum required';
  end if;
  if position(v_row.institution_id::text in p_recovery_object_path) <> 1 then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery path must be institution-scoped';
  end if;

  update public.data_protection_document_recovery
  set operation_status = 'QUARANTINED',
      recovery_object_path = p_recovery_object_path,
      content_checksum_sha256 = lower(p_content_checksum_sha256),
      file_size_bytes = p_file_size_bytes,
      content_type = p_content_type,
      original_object_etag = p_original_object_etag,
      failure_code = null,
      failure_reason = null,
      correlation_id = case
        when length(btrim(coalesce(p_correlation_id, ''))) >= 8 then btrim(p_correlation_id)
        else correlation_id
      end,
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  update public.admission_application_documents
  set quarantined_at = now(),
      quarantine_recovery_id = p_recovery_id,
      is_current = false,
      updated_at = now()
  where id = v_row.original_document_id
    and institution_id = v_row.institution_id
    and quarantined_at is null;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_row.initiated_by,
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_QUARANTINED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'QUARANTINED',
      'checksumPresent', true
    ),
    v_row.quarantine_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_finalize_document_quarantine(
  uuid, text, text, bigint, text, text, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Finalize restore metadata (after verified recovery copy + destination checks)
-- ---------------------------------------------------------------------------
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
  v_conflict uuid;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  if v_row.original_document_id <> p_confirm_document_id then
    raise exception 'DATA_PROTECTION_VALIDATION: document confirmation mismatch';
  end if;

  if v_row.operation_status = 'RESTORED' then
    return v_row;
  end if;

  if v_row.operation_status not in ('QUARANTINED', 'RESTORING', 'NEEDS_RECONCILIATION') then
    raise exception 'DATA_PROTECTION_CONFLICT: recovery status % cannot restore',
      v_row.operation_status;
  end if;

  if v_row.recovery_object_path is null or v_row.content_checksum_sha256 is null then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery copy metadata incomplete';
  end if;

  select d.id into v_conflict
  from public.admission_application_documents d
  where d.application_id = v_row.application_id
    and d.document_type_id = v_row.document_type_id
    and d.institution_id = v_row.institution_id
    and d.is_current = true
    and d.quarantined_at is null
    and d.id <> v_row.original_document_id
  limit 1;

  if v_conflict is not null then
    update public.data_protection_document_recovery
    set eligibility = 'CONFLICT',
        failure_code = 'RESTORE_COLLISION',
        failure_reason = 'An active current document already occupies this type.',
        operation_status = 'QUARANTINED',
        updated_at = now()
    where id = p_recovery_id;
    raise exception 'DATA_PROTECTION_CONFLICT: restore destination occupied';
  end if;

  update public.admission_application_documents
  set quarantined_at = null,
      quarantine_recovery_id = null,
      is_current = true,
      updated_at = now()
  where id = v_row.original_document_id
    and institution_id = v_row.institution_id;

  update public.data_protection_document_recovery
  set operation_status = 'RESTORED',
      eligibility = 'ELIGIBLE',
      restored_by = v_actor,
      restored_at = now(),
      failure_code = null,
      failure_reason = null,
      correlation_id = case
        when length(btrim(coalesce(p_correlation_id, ''))) >= 8 then btrim(p_correlation_id)
        else correlation_id
      end,
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'DOCUMENT_RESTORED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'RESTORED'
    ),
    'Document restored from quarantine copy verification.',
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  from public, anon, authenticated;

-- Mark failure / reconciliation without deleting Storage objects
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  -- Only the initiating actor or canonical GSA may mark failure / reconciliation.
  if not public.is_canonical_global_super_admin() and v_actor <> v_row.initiated_by then
    raise exception 'DATA_PROTECTION_FORBIDDEN: only the initiator or GLOBAL_SUPER_ADMIN may mark failure';
  end if;

  update public.data_protection_document_recovery
  set operation_status = case
        when p_needs_reconciliation then 'NEEDS_RECONCILIATION'
        else 'FAILED'
      end,
      failure_code = left(coalesce(p_failure_code, 'UNKNOWN'), 80),
      failure_reason = left(coalesce(p_failure_reason, 'Recovery operation failed'), 500),
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    coalesce(v_actor, v_row.initiated_by),
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_RECOVERY_FAILED',
    v_row.id,
    jsonb_build_object(
      'status', v_row.operation_status,
      'failureCode', v_row.failure_code
    ),
    v_row.failure_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Begin quarantine (durable pending row before Storage copy)
-- ---------------------------------------------------------------------------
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
  v_actor uuid := auth.uid();
  v_doc public.admission_application_documents%rowtype;
  v_category text;
  v_actor_institution uuid;
  v_existing public.data_protection_document_recovery%rowtype;
  v_row public.data_protection_document_recovery%rowtype;
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then
    raise exception 'DATA_PROTECTION_VALIDATION: idempotency key required';
  end if;
  if p_correlation_id is null or length(btrim(p_correlation_id)) < 8 then
    raise exception 'DATA_PROTECTION_VALIDATION: correlation id required';
  end if;
  if p_quarantine_reason is null or length(btrim(p_quarantine_reason)) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: quarantine reason must be at least 10 characters';
  end if;

  select * into v_existing
  from public.data_protection_document_recovery
  where idempotency_key = btrim(p_idempotency_key);

  if found then
    return v_existing;
  end if;

  select d.* into v_doc
  from public.admission_application_documents d
  where d.id = p_document_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: document missing';
  end if;

  if not public.is_canonical_global_super_admin() then
    if not public.is_admissions_documents_uploader() then
      raise exception 'DATA_PROTECTION_FORBIDDEN: admissions document uploader required';
    end if;
    select u.institution_id into v_actor_institution
    from public.users u
    where u.id = v_actor;
    if v_actor_institution is null
       or v_actor_institution is distinct from v_doc.institution_id then
      raise exception 'DATA_PROTECTION_FORBIDDEN: cross-institution quarantine denied';
    end if;
  end if;

  select t.category into v_category
  from public.admission_document_types t
  where t.id = v_doc.document_type_id
    and t.institution_id = v_doc.institution_id;

  if v_category is distinct from 'OTHER' then
    raise exception 'DATA_PROTECTION_PROTECTED: only OTHER category documents may be quarantined';
  end if;

  if v_doc.document_status not in ('UPLOADED', 'REJECTED') then
    raise exception 'DATA_PROTECTION_PROTECTED: document status % is not eligible', v_doc.document_status;
  end if;

  if v_doc.quarantined_at is not null then
    raise exception 'DATA_PROTECTION_CONFLICT: document already quarantined';
  end if;

  if v_doc.storage_bucket is distinct from 'admission-documents' then
    raise exception 'DATA_PROTECTION_UNSUPPORTED: unexpected storage bucket';
  end if;

  insert into public.data_protection_document_recovery (
    institution_id,
    entity_type,
    module,
    document_category,
    original_document_id,
    application_id,
    document_type_id,
    original_bucket,
    original_object_path,
    recovery_bucket,
    file_size_bytes,
    content_type,
    operation_status,
    quarantine_reason,
    eligibility,
    initiated_by,
    idempotency_key,
    correlation_id
  ) values (
    v_doc.institution_id,
    'ADMISSIONS_APPLICATION_DOCUMENT',
    'ADMISSIONS',
    'OTHER',
    v_doc.id,
    v_doc.application_id,
    v_doc.document_type_id,
    v_doc.storage_bucket,
    v_doc.storage_path,
    'document-recovery-quarantine',
    v_doc.file_size_bytes,
    v_doc.mime_type,
    'COPYING',
    btrim(p_quarantine_reason),
    'ELIGIBLE',
    v_actor,
    btrim(p_idempotency_key),
    btrim(p_correlation_id)
  )
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_actor,
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_QUARANTINE_REQUESTED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'COPYING'
    ),
    v_row.quarantine_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  from public, anon, authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
values ('20261016190000', '20261016190000_data_protection_document_recovery', array[$issm_body_20261016190000$-- Data Protection Phase 4: document quarantine & recovery (Admissions OTHER only).
-- Does not purge Storage originals. Does not grant legacy SUPER_ADMIN recovery powers.
-- Quarantine bucket is private; authenticated clients have no Storage policies on it.
--
-- Gate A (schema install): mutating RPCs are created but EXECUTE is revoked from
-- PUBLIC / anon / authenticated so PostgREST JWTs cannot invoke them while the
-- app feature flag is off. Gate B must add a DB-enforced activation latch and
-- a least-privilege EXECUTE path before operational recovery is enabled.
-- See scripts/data-protection/PHASE4_GATE_B_ACTIVATION.md.

-- ---------------------------------------------------------------------------
-- Soft-hide columns on admission application documents
-- ---------------------------------------------------------------------------
alter table public.admission_application_documents
  add column if not exists quarantined_at timestamptz,
  add column if not exists quarantine_recovery_id uuid;

comment on column public.admission_application_documents.quarantined_at is
  'When set, document is unavailable in normal Admissions views. Original Storage object is retained.';
comment on column public.admission_application_documents.quarantine_recovery_id is
  'Active recovery operation id while quarantined.';

create index if not exists admission_application_documents_quarantined_idx
  on public.admission_application_documents (institution_id, quarantined_at)
  where quarantined_at is not null;

-- ---------------------------------------------------------------------------
-- Private quarantine bucket (reviewable config only — not applied to prod here)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'document-recovery-quarantine',
  'document-recovery-quarantine',
  false,
  26214400,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No authenticated Storage policies: service-role server operations only.
drop policy if exists document_recovery_quarantine_select on storage.objects;
drop policy if exists document_recovery_quarantine_insert on storage.objects;
drop policy if exists document_recovery_quarantine_update on storage.objects;
drop policy if exists document_recovery_quarantine_delete on storage.objects;

-- ---------------------------------------------------------------------------
-- Recovery metadata
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_document_recovery (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  campus_id uuid references public.campuses (id) on delete restrict,
  entity_type text not null,
  module text not null,
  document_category text not null,
  original_document_id uuid not null,
  application_id uuid,
  document_type_id uuid,
  original_bucket text not null,
  original_object_path text not null,
  recovery_bucket text not null default 'document-recovery-quarantine',
  recovery_object_path text,
  original_object_etag text,
  file_size_bytes bigint,
  content_type text,
  content_checksum_sha256 text,
  operation_status text not null default 'PENDING',
  quarantine_reason text not null,
  eligibility text not null default 'ELIGIBLE',
  initiated_by uuid not null references public.users (id) on delete restrict,
  initiated_at timestamptz not null default now(),
  restored_by uuid references public.users (id) on delete restrict,
  restored_at timestamptz,
  failure_code text,
  failure_reason text,
  idempotency_key text not null,
  correlation_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_doc_recovery_entity_type_check check (
    entity_type = 'ADMISSIONS_APPLICATION_DOCUMENT'
  ),
  constraint data_protection_doc_recovery_module_check check (
    module = 'ADMISSIONS'
  ),
  constraint data_protection_doc_recovery_category_check check (
    document_category = 'OTHER'
  ),
  constraint data_protection_doc_recovery_bucket_check check (
    original_bucket = 'admission-documents'
    and recovery_bucket = 'document-recovery-quarantine'
  ),
  constraint data_protection_doc_recovery_status_check check (
    operation_status in (
      'PENDING',
      'COPYING',
      'QUARANTINED',
      'RESTORING',
      'RESTORED',
      'FAILED',
      'NEEDS_RECONCILIATION'
    )
  ),
  constraint data_protection_doc_recovery_eligibility_check check (
    eligibility in ('ELIGIBLE', 'CONFLICT', 'PROTECTED', 'UNSUPPORTED', 'INELIGIBLE')
  ),
  constraint data_protection_doc_recovery_reason_not_blank check (
    length(btrim(quarantine_reason)) >= 10
  ),
  constraint data_protection_doc_recovery_idempotency_unique unique (idempotency_key),
  constraint data_protection_doc_recovery_correlation_not_blank check (
    length(btrim(correlation_id)) >= 8
  ),
  constraint data_protection_doc_recovery_paths_not_blank check (
    length(btrim(original_object_path)) > 0
    and (recovery_object_path is null or length(btrim(recovery_object_path)) > 0)
  )
);

comment on table public.data_protection_document_recovery is
  'Phase 4 document quarantine/recovery operations. Metadata only — never stores signed URLs or file bytes.';

create index if not exists data_protection_doc_recovery_institution_status_idx
  on public.data_protection_document_recovery (institution_id, operation_status, initiated_at desc);
create index if not exists data_protection_doc_recovery_document_idx
  on public.data_protection_document_recovery (original_document_id, initiated_at desc);
create index if not exists data_protection_doc_recovery_status_idx
  on public.data_protection_document_recovery (operation_status, initiated_at desc);

alter table public.data_protection_document_recovery
  add constraint data_protection_doc_recovery_document_fkey
  foreign key (original_document_id)
  references public.admission_application_documents (id)
  on delete restrict;

alter table public.admission_application_documents
  add constraint admission_application_documents_quarantine_recovery_fkey
  foreign key (quarantine_recovery_id)
  references public.data_protection_document_recovery (id)
  on delete restrict;

create or replace function public.data_protection_document_recovery_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.data_protection_document_recovery_set_updated_at()
  from public, anon, authenticated;

drop trigger if exists data_protection_document_recovery_set_updated_at
  on public.data_protection_document_recovery;
create trigger data_protection_document_recovery_set_updated_at
before update on public.data_protection_document_recovery
for each row execute function public.data_protection_document_recovery_set_updated_at();

alter table public.data_protection_document_recovery enable row level security;
alter table public.data_protection_document_recovery force row level security;
revoke all on table public.data_protection_document_recovery
  from public, anon, authenticated;

-- GSA may select recovery metadata. Mutations go through SECURITY DEFINER RPCs.
grant select on table public.data_protection_document_recovery to authenticated;

create policy data_protection_doc_recovery_select_gsa
  on public.data_protection_document_recovery
  for select to authenticated
  using (public.is_canonical_global_super_admin());

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------
-- Drop prior signature if an earlier draft of this migration was applied in a disposable DB.
drop function if exists public.data_protection_write_document_audit(uuid, uuid, text, uuid, jsonb, text, text);
create or replace function public.data_protection_write_document_audit(
  p_institution_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_action text,
  p_entity_id uuid,
  p_after jsonb,
  p_reason text,
  p_request_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(nullif(btrim(p_actor_role), ''), 'UNKNOWN');
begin
  -- Never attribute staff actions to GLOBAL_SUPER_ADMIN.
  if v_role = 'GLOBAL_SUPER_ADMIN' and not public.is_canonical_global_super_admin() then
    v_role := 'ADMISSIONS_STAFF';
  end if;

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_json,
    reason,
    request_id,
    metadata
  ) values (
    p_institution_id,
    p_actor_user_id,
    v_role,
    p_action,
    'DATA_PROTECTION_DOCUMENT_RECOVERY',
    p_entity_id,
    coalesce(p_after, '{}'::jsonb),
    p_reason,
    p_request_id,
    jsonb_build_object('module', 'DATA_PROTECTION', 'phase', 4)
  );
exception
  when others then
    raise;
end;
$$;

revoke all on function public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Finalize quarantine metadata (after verified Storage copy)
-- ---------------------------------------------------------------------------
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  if not public.is_canonical_global_super_admin() then
    if v_actor <> v_row.initiated_by then
      raise exception 'DATA_PROTECTION_FORBIDDEN: only the initiating actor may finalize quarantine';
    end if;
    if not public.is_admissions_documents_uploader() then
      raise exception 'DATA_PROTECTION_FORBIDDEN: admissions document uploader required';
    end if;
  end if;

  if v_row.operation_status = 'QUARANTINED'
     and v_row.recovery_object_path is not distinct from p_recovery_object_path
     and v_row.content_checksum_sha256 is not distinct from p_content_checksum_sha256 then
    return v_row;
  end if;

  if v_row.operation_status not in ('PENDING', 'COPYING', 'NEEDS_RECONCILIATION') then
    raise exception 'DATA_PROTECTION_CONFLICT: recovery status % cannot finalize quarantine',
      v_row.operation_status;
  end if;

  if p_recovery_object_path is null or length(btrim(p_recovery_object_path)) = 0 then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery object path required';
  end if;
  if p_content_checksum_sha256 is null or length(btrim(p_content_checksum_sha256)) < 32 then
    raise exception 'DATA_PROTECTION_VALIDATION: checksum required';
  end if;
  if position(v_row.institution_id::text in p_recovery_object_path) <> 1 then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery path must be institution-scoped';
  end if;

  update public.data_protection_document_recovery
  set operation_status = 'QUARANTINED',
      recovery_object_path = p_recovery_object_path,
      content_checksum_sha256 = lower(p_content_checksum_sha256),
      file_size_bytes = p_file_size_bytes,
      content_type = p_content_type,
      original_object_etag = p_original_object_etag,
      failure_code = null,
      failure_reason = null,
      correlation_id = case
        when length(btrim(coalesce(p_correlation_id, ''))) >= 8 then btrim(p_correlation_id)
        else correlation_id
      end,
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  update public.admission_application_documents
  set quarantined_at = now(),
      quarantine_recovery_id = p_recovery_id,
      is_current = false,
      updated_at = now()
  where id = v_row.original_document_id
    and institution_id = v_row.institution_id
    and quarantined_at is null;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_row.initiated_by,
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_QUARANTINED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'QUARANTINED',
      'checksumPresent', true
    ),
    v_row.quarantine_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_finalize_document_quarantine(
  uuid, text, text, bigint, text, text, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Finalize restore metadata (after verified recovery copy + destination checks)
-- ---------------------------------------------------------------------------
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
  v_conflict uuid;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  if v_row.original_document_id <> p_confirm_document_id then
    raise exception 'DATA_PROTECTION_VALIDATION: document confirmation mismatch';
  end if;

  if v_row.operation_status = 'RESTORED' then
    return v_row;
  end if;

  if v_row.operation_status not in ('QUARANTINED', 'RESTORING', 'NEEDS_RECONCILIATION') then
    raise exception 'DATA_PROTECTION_CONFLICT: recovery status % cannot restore',
      v_row.operation_status;
  end if;

  if v_row.recovery_object_path is null or v_row.content_checksum_sha256 is null then
    raise exception 'DATA_PROTECTION_VALIDATION: recovery copy metadata incomplete';
  end if;

  select d.id into v_conflict
  from public.admission_application_documents d
  where d.application_id = v_row.application_id
    and d.document_type_id = v_row.document_type_id
    and d.institution_id = v_row.institution_id
    and d.is_current = true
    and d.quarantined_at is null
    and d.id <> v_row.original_document_id
  limit 1;

  if v_conflict is not null then
    update public.data_protection_document_recovery
    set eligibility = 'CONFLICT',
        failure_code = 'RESTORE_COLLISION',
        failure_reason = 'An active current document already occupies this type.',
        operation_status = 'QUARANTINED',
        updated_at = now()
    where id = p_recovery_id;
    raise exception 'DATA_PROTECTION_CONFLICT: restore destination occupied';
  end if;

  update public.admission_application_documents
  set quarantined_at = null,
      quarantine_recovery_id = null,
      is_current = true,
      updated_at = now()
  where id = v_row.original_document_id
    and institution_id = v_row.institution_id;

  update public.data_protection_document_recovery
  set operation_status = 'RESTORED',
      eligibility = 'ELIGIBLE',
      restored_by = v_actor,
      restored_at = now(),
      failure_code = null,
      failure_reason = null,
      correlation_id = case
        when length(btrim(coalesce(p_correlation_id, ''))) >= 8 then btrim(p_correlation_id)
        else correlation_id
      end,
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'DOCUMENT_RESTORED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'RESTORED'
    ),
    'Document restored from quarantine copy verification.',
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_finalize_document_restore(uuid, uuid, text)
  from public, anon, authenticated;

-- Mark failure / reconciliation without deleting Storage objects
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
  v_row public.data_protection_document_recovery%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  select * into v_row
  from public.data_protection_document_recovery
  where id = p_recovery_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: recovery record missing';
  end if;

  -- Only the initiating actor or canonical GSA may mark failure / reconciliation.
  if not public.is_canonical_global_super_admin() and v_actor <> v_row.initiated_by then
    raise exception 'DATA_PROTECTION_FORBIDDEN: only the initiator or GLOBAL_SUPER_ADMIN may mark failure';
  end if;

  update public.data_protection_document_recovery
  set operation_status = case
        when p_needs_reconciliation then 'NEEDS_RECONCILIATION'
        else 'FAILED'
      end,
      failure_code = left(coalesce(p_failure_code, 'UNKNOWN'), 80),
      failure_reason = left(coalesce(p_failure_reason, 'Recovery operation failed'), 500),
      updated_at = now()
  where id = p_recovery_id
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    coalesce(v_actor, v_row.initiated_by),
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_RECOVERY_FAILED',
    v_row.id,
    jsonb_build_object(
      'status', v_row.operation_status,
      'failureCode', v_row.failure_code
    ),
    v_row.failure_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Begin quarantine (durable pending row before Storage copy)
-- ---------------------------------------------------------------------------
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
  v_actor uuid := auth.uid();
  v_doc public.admission_application_documents%rowtype;
  v_category text;
  v_actor_institution uuid;
  v_existing public.data_protection_document_recovery%rowtype;
  v_row public.data_protection_document_recovery%rowtype;
begin
  if v_actor is null then
    raise exception 'DATA_PROTECTION_FORBIDDEN: authentication required';
  end if;

  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then
    raise exception 'DATA_PROTECTION_VALIDATION: idempotency key required';
  end if;
  if p_correlation_id is null or length(btrim(p_correlation_id)) < 8 then
    raise exception 'DATA_PROTECTION_VALIDATION: correlation id required';
  end if;
  if p_quarantine_reason is null or length(btrim(p_quarantine_reason)) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: quarantine reason must be at least 10 characters';
  end if;

  select * into v_existing
  from public.data_protection_document_recovery
  where idempotency_key = btrim(p_idempotency_key);

  if found then
    return v_existing;
  end if;

  select d.* into v_doc
  from public.admission_application_documents d
  where d.id = p_document_id
  for update;

  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: document missing';
  end if;

  if not public.is_canonical_global_super_admin() then
    if not public.is_admissions_documents_uploader() then
      raise exception 'DATA_PROTECTION_FORBIDDEN: admissions document uploader required';
    end if;
    select u.institution_id into v_actor_institution
    from public.users u
    where u.id = v_actor;
    if v_actor_institution is null
       or v_actor_institution is distinct from v_doc.institution_id then
      raise exception 'DATA_PROTECTION_FORBIDDEN: cross-institution quarantine denied';
    end if;
  end if;

  select t.category into v_category
  from public.admission_document_types t
  where t.id = v_doc.document_type_id
    and t.institution_id = v_doc.institution_id;

  if v_category is distinct from 'OTHER' then
    raise exception 'DATA_PROTECTION_PROTECTED: only OTHER category documents may be quarantined';
  end if;

  if v_doc.document_status not in ('UPLOADED', 'REJECTED') then
    raise exception 'DATA_PROTECTION_PROTECTED: document status % is not eligible', v_doc.document_status;
  end if;

  if v_doc.quarantined_at is not null then
    raise exception 'DATA_PROTECTION_CONFLICT: document already quarantined';
  end if;

  if v_doc.storage_bucket is distinct from 'admission-documents' then
    raise exception 'DATA_PROTECTION_UNSUPPORTED: unexpected storage bucket';
  end if;

  insert into public.data_protection_document_recovery (
    institution_id,
    entity_type,
    module,
    document_category,
    original_document_id,
    application_id,
    document_type_id,
    original_bucket,
    original_object_path,
    recovery_bucket,
    file_size_bytes,
    content_type,
    operation_status,
    quarantine_reason,
    eligibility,
    initiated_by,
    idempotency_key,
    correlation_id
  ) values (
    v_doc.institution_id,
    'ADMISSIONS_APPLICATION_DOCUMENT',
    'ADMISSIONS',
    'OTHER',
    v_doc.id,
    v_doc.application_id,
    v_doc.document_type_id,
    v_doc.storage_bucket,
    v_doc.storage_path,
    'document-recovery-quarantine',
    v_doc.file_size_bytes,
    v_doc.mime_type,
    'COPYING',
    btrim(p_quarantine_reason),
    'ELIGIBLE',
    v_actor,
    btrim(p_idempotency_key),
    btrim(p_correlation_id)
  )
  returning * into v_row;

  perform public.data_protection_write_document_audit(
    v_row.institution_id,
    v_actor,
    case when public.is_canonical_global_super_admin() then 'GLOBAL_SUPER_ADMIN' else 'ADMISSIONS_STAFF' end,
    'DOCUMENT_QUARANTINE_REQUESTED',
    v_row.id,
    jsonb_build_object(
      'documentId', v_row.original_document_id,
      'status', 'COPYING'
    ),
    v_row.quarantine_reason,
    v_row.correlation_id
  );

  return v_row;
end;
$$;

-- Gate A lockdown: no PostgREST EXECUTE for clients.
revoke all on function public.data_protection_begin_document_quarantine(uuid, text, text, text)
  from public, anon, authenticated;
$issm_body_20261016190000$]::text[], current_user);
do $issm_check_20261016190000$
declare
  v_count integer;
  v_prior text;
  v_exec boolean;
begin
  select history_fp into v_prior from issm_expect;
  select count(*) into v_count from supabase_migrations.schema_migrations where version = '20261016190000';
  if v_count <> 1 then raise exception 'updated_row_count'; end if;
  select count(*) into v_count from supabase_migrations.schema_migrations;
  if v_count <> 159 then raise exception 'history_count_after'; end if;
  if (select name from supabase_migrations.schema_migrations where version = '20261016190000') is distinct from '20261016190000_data_protection_document_recovery' then
    raise exception 'name_mismatch';
  end if;
  if (select cardinality(statements) from supabase_migrations.schema_migrations where version = '20261016190000') is distinct from 1 then
    raise exception 'statement_cardinality';
  end if;
  if (select encode(extensions.digest(convert_to(replace(statements[1], E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex') from supabase_migrations.schema_migrations where version = '20261016190000') is distinct from '81ec5377ebe4550c63b98a3031c6d1b0c53708cca672ab48f662c94bebb28c14' then
    raise exception 'statement_sha';
  end if;
  if (select encode(extensions.digest(convert_to(coalesce(string_agg(
  version || chr(1) || coalesce(name, '') || chr(1) || coalesce(created_by, '') || chr(1) ||
  coalesce(idempotency_key, '') || chr(1) ||
  coalesce(encode(extensions.digest(convert_to(replace(coalesce(statements[1], ''), E'\r\n', E'\n'), 'UTF8'), 'sha256'), 'hex'), '') || chr(1) ||
  coalesce(cardinality(statements)::text, '') || chr(1) ||
  coalesce(cardinality(rollback)::text, '')
, chr(10) order by version), ''), 'UTF8'), 'sha256'), 'hex')
from supabase_migrations.schema_migrations
where version <> '20261016190000') is distinct from v_prior then
    raise exception 'other_rows_changed';
  end if;
  if to_regclass('public.data_protection_document_recovery') is null then
    raise exception 'document_recovery_missing_after';
  end if;
  -- Gate A lockdown: exact function identities. NULL or true both fail closed.
  -- Last observed history is a snapshot. This locked transaction rechecks it and aborts on drift.

  if to_regprocedure('public.data_protection_begin_document_quarantine(uuid, text, text, text)') is null then
    raise exception 'begin_document_quarantine_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'data_protection_begin_document_quarantine'
  ) is distinct from 1 then
    raise exception 'begin_document_quarantine_unexpected_overload';
  end if;
  select has_function_privilege('public', 'public.data_protection_begin_document_quarantine(uuid, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'public_can_execute_begin_document_quarantine';
  end if;
  select has_function_privilege('anon', 'public.data_protection_begin_document_quarantine(uuid, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'anon_can_execute_begin_document_quarantine';
  end if;
  select has_function_privilege('authenticated', 'public.data_protection_begin_document_quarantine(uuid, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'authenticated_can_execute_begin_document_quarantine';
  end if;

  if to_regprocedure('public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)') is null then
    raise exception 'finalize_document_quarantine_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'data_protection_finalize_document_quarantine'
  ) is distinct from 1 then
    raise exception 'finalize_document_quarantine_unexpected_overload';
  end if;
  select has_function_privilege('public', 'public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'public_can_execute_finalize_document_quarantine';
  end if;
  select has_function_privilege('anon', 'public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'anon_can_execute_finalize_document_quarantine';
  end if;
  select has_function_privilege('authenticated', 'public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'authenticated_can_execute_finalize_document_quarantine';
  end if;

  if to_regprocedure('public.data_protection_finalize_document_restore(uuid, uuid, text)') is null then
    raise exception 'finalize_document_restore_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'data_protection_finalize_document_restore'
  ) is distinct from 1 then
    raise exception 'finalize_document_restore_unexpected_overload';
  end if;
  select has_function_privilege('public', 'public.data_protection_finalize_document_restore(uuid, uuid, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'public_can_execute_finalize_document_restore';
  end if;
  select has_function_privilege('anon', 'public.data_protection_finalize_document_restore(uuid, uuid, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'anon_can_execute_finalize_document_restore';
  end if;
  select has_function_privilege('authenticated', 'public.data_protection_finalize_document_restore(uuid, uuid, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'authenticated_can_execute_finalize_document_restore';
  end if;

  if to_regprocedure('public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)') is null then
    raise exception 'mark_document_recovery_failed_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'data_protection_mark_document_recovery_failed'
  ) is distinct from 1 then
    raise exception 'mark_document_recovery_failed_unexpected_overload';
  end if;
  select has_function_privilege('public', 'public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'public_can_execute_mark_document_recovery_failed';
  end if;
  select has_function_privilege('anon', 'public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'anon_can_execute_mark_document_recovery_failed';
  end if;
  select has_function_privilege('authenticated', 'public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'authenticated_can_execute_mark_document_recovery_failed';
  end if;

  if to_regprocedure('public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)') is null then
    raise exception 'write_document_audit_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'data_protection_write_document_audit'
  ) is distinct from 1 then
    raise exception 'write_document_audit_unexpected_overload';
  end if;
  select has_function_privilege('public', 'public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'public_can_execute_write_document_audit';
  end if;
  select has_function_privilege('anon', 'public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'anon_can_execute_write_document_audit';
  end if;
  select has_function_privilege('authenticated', 'public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception 'authenticated_can_execute_write_document_audit';
  end if;
end
$issm_check_20261016190000$;
-- On any exception above, transaction rolls back (psql ON_ERROR_STOP).
commit;
select 'status=APPLIED_20261016190000';
