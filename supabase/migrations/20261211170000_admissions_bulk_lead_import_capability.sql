-- Scoped, revocable bulk lead import capability for individual Admissions staff.
-- Does not elevate counsellors to Lead Ops (assign/reassign/settings/export).
--
-- Precedence: Lead Ops manager OR explicit allowed override for bulk_lead_import.
-- Ownership: non–Lead-Ops importers may only create/read/update their own batches
-- (uploaded_by = auth.uid()) and rows belonging to those batches. Assignment for
-- scoped importers is forced to FIXED_STAFF → self (no spoofing / reassignment).
--
-- Rollback (after app no longer reads these objects):
--   drop trigger if exists guard_admission_lead_import_row_assignment_biud
--     on public.admission_lead_import_rows;
--   drop function if exists public.guard_admission_lead_import_row_assignment();
--   drop trigger if exists guard_admission_lead_import_batch_ownership_biud
--     on public.admission_lead_import_batches;
--   drop function if exists public.guard_admission_lead_import_batch_ownership();
--   drop function if exists public.admissions_can_access_import_batch(uuid);
--   drop function if exists public.is_admissions_bulk_lead_importer();
--   drop function if exists public.has_admissions_staff_capability(text);
--   drop table if exists public.admission_staff_capability_overrides;
--   -- restore prior import RLS / get_admission_lead_import_page from
--   -- 20261203190000_admissions_bulk_import_page_rpc_and_staging_bucket.sql

create table if not exists public.admission_staff_capability_overrides (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  staff_user_id uuid not null references public.users (id) on delete restrict,
  capability text not null,
  allowed boolean not null,
  updated_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_staff_capability_overrides_capability_check check (
    capability in ('bulk_lead_import')
  ),
  constraint admission_staff_capability_overrides_staff_capability_uidx
    unique (institution_id, staff_user_id, capability)
);

create index if not exists admission_staff_capability_overrides_staff_idx
  on public.admission_staff_capability_overrides (institution_id, staff_user_id);

drop trigger if exists admission_staff_capability_overrides_set_updated_at
  on public.admission_staff_capability_overrides;
create trigger admission_staff_capability_overrides_set_updated_at
before update on public.admission_staff_capability_overrides
for each row execute function public.set_updated_at();

alter table public.admission_staff_capability_overrides enable row level security;
alter table public.admission_staff_capability_overrides force row level security;
revoke all on table public.admission_staff_capability_overrides from public, anon, authenticated;

create policy admission_staff_capability_overrides_select
  on public.admission_staff_capability_overrides
  for select
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (
      staff_user_id = (select public.current_app_user_id())
      or (select public.is_admissions_lead_ops_manager())
    )
  );

grant select on table public.admission_staff_capability_overrides to authenticated;

comment on table public.admission_staff_capability_overrides is
  'Per-staff Admissions capability overrides. Explicit rows beat role defaults. No authenticated write policies.';

create or replace function public.has_admissions_staff_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admission_staff_capability_overrides o
    where o.institution_id = (select public.current_app_user_institution_id())
      and o.staff_user_id = (select auth.uid())
      and o.capability = p_capability
      and o.allowed = true
  );
$$;

revoke all on function public.has_admissions_staff_capability(text) from public, anon;
grant execute on function public.has_admissions_staff_capability(text) to authenticated;

create or replace function public.is_admissions_bulk_lead_importer()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
    and (select public.current_user_has_module('ADMISSIONS'))
    and (
      (select public.is_admissions_lead_ops_manager())
      or (select public.has_admissions_staff_capability('bulk_lead_import'))
    );
$$;

revoke all on function public.is_admissions_bulk_lead_importer() from public, anon;
grant execute on function public.is_admissions_bulk_lead_importer() to authenticated;

comment on function public.is_admissions_bulk_lead_importer() is
  'Lead Ops managers plus staff with an allowed bulk_lead_import capability override.';

-- Own-batch access for scoped importers; Lead Ops retain institution-wide access.
-- Always enforce parent-batch REAL/TEST scope visibility and non-archived state.
create or replace function public.admissions_can_access_import_batch(p_batch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admission_lead_import_batches b
    where b.id = p_batch_id
      and b.institution_id = (select public.current_app_user_institution_id())
      and b.archived_at is null
      and public.operational_scope_visible(b.scope_id)
      and (
        (select public.is_admissions_lead_ops_manager())
        or (
          (select public.is_admissions_bulk_lead_importer())
          and b.uploaded_by = (select auth.uid())
        )
      )
  );
$$;

revoke all on function public.admissions_can_access_import_batch(uuid) from public, anon;
grant execute on function public.admissions_can_access_import_batch(uuid) to authenticated;

-- Force ownership + self-assignment for non–Lead-Ops importers (blocks spoofing).
-- Bypass non-authenticated roles so service_role / SECURITY DEFINER chunk processors
-- can continue leasing and finalizing batches (same pattern as
-- guard_admission_lead_import_batch_update).
create or replace function public.guard_admission_lead_import_batch_ownership()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_ops boolean;
begin
  -- Invoker trigger: current_user is service_role for chunk processors, authenticated for app writes.
  if current_user <> 'authenticated' then
    return new;
  end if;

  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_is_ops := public.is_admissions_lead_ops_manager();

  if not v_is_ops then
    if not public.has_admissions_staff_capability('bulk_lead_import') then
      raise exception 'forbidden' using errcode = '42501';
    end if;

    -- Always stamp the authenticated actor; reject spoofed uploaders.
    new.uploaded_by := v_uid;
    -- Scoped importers may only create leads assigned to themselves.
    new.assignment_strategy := 'FIXED_STAFF';
    new.fixed_assignee_user_id := v_uid;

    if tg_op = 'UPDATE' then
      if old.uploaded_by is distinct from v_uid then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      if new.confirmed_by is not null and new.confirmed_by is distinct from v_uid then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
  else
    -- Lead Ops: still require a real uploader in-institution; default to actor when null.
    if new.uploaded_by is null then
      new.uploaded_by := v_uid;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_admission_lead_import_batch_ownership()
  from public, anon, authenticated;

drop trigger if exists guard_admission_lead_import_batch_ownership_biud
  on public.admission_lead_import_batches;
create trigger guard_admission_lead_import_batch_ownership_biud
before insert or update on public.admission_lead_import_batches
for each row execute function public.guard_admission_lead_import_batch_ownership();

-- Block direct authenticated row mutations that:
--   * forge processor-owned outcomes (created_lead_id, ACCEPTED/SKIPPED)
--   * reassign to another staff member
--   * attach existing_lead_id outside portfolio visibility
-- Preview statuses and NEEDS_REVIEW → VALID (discard optionals) remain allowed.
-- service_role / SECURITY DEFINER processors bypass (current_user <> authenticated).
create or replace function public.guard_admission_lead_import_row_assignment()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_ops boolean;
  v_existing_assignee uuid;
begin
  -- Invoker trigger: service_role / DEFINER processors bypass; authenticated clients are gated.
  if current_user <> 'authenticated' then
    return new;
  end if;

  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Processor-owned fields: authenticated clients may never forge outcomes.
  if new.created_lead_id is not null
     and (tg_op = 'INSERT' or new.created_lead_id is distinct from old.created_lead_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('VALID', 'DUPLICATE', 'NEEDS_REVIEW', 'INVALID') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status then
    -- Legitimate authenticated transition: discard optionals (NEEDS_REVIEW → VALID).
    if not (old.status = 'NEEDS_REVIEW' and new.status = 'VALID') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  if new.status in ('ACCEPTED', 'SKIPPED') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_is_ops := public.is_admissions_lead_ops_manager();
  if v_is_ops then
    return new;
  end if;

  if not public.has_admissions_staff_capability('bulk_lead_import') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if new.assigned_to_user_id is not null
     and new.assigned_to_user_id is distinct from v_uid then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if new.existing_lead_id is not null then
    select l.assigned_to_user_id
      into v_existing_assignee
    from public.admission_leads l
    where l.id = new.existing_lead_id
      and l.institution_id = new.institution_id
      and l.deleted_at is null;

    if not found then
      raise exception 'forbidden' using errcode = '42501';
    end if;

    if not public.admissions_lead_row_visible(v_existing_assignee) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_admission_lead_import_row_assignment()
  from public, anon, authenticated;

drop trigger if exists guard_admission_lead_import_row_assignment_biud
  on public.admission_lead_import_rows;
create trigger guard_admission_lead_import_row_assignment_biud
before insert or update on public.admission_lead_import_rows
for each row execute function public.guard_admission_lead_import_row_assignment();

-- SELECT: Lead Ops see all institution batches; scoped importers see only own uploads.
-- Removes broad leads-reader visibility of import history. Preserve REAL/TEST isolation.
drop policy if exists admission_lead_import_batches_select on public.admission_lead_import_batches;
create policy admission_lead_import_batches_select
  on public.admission_lead_import_batches for select to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.operational_scope_visible(scope_id))
    and (
      (select public.is_admissions_lead_ops_manager())
      or (
        (select public.is_admissions_bulk_lead_importer())
        and uploaded_by = (select auth.uid())
      )
    )
  );

-- Processor path (lead-import-chunks.ts): service_role acquires leases, heartbeats,
-- finalizes batches, attributes preview duplicates, and falls back to row updates
-- when the set-based chunk RPC is unavailable. Keep privileges narrowly scoped to
-- SELECT/UPDATE (no INSERT/DELETE). Chunk creation remains on
-- admissions_bulk_import_process_valid_chunk (service_role EXECUTE only).
grant select, update on table public.admission_lead_import_batches to service_role;
grant select, update on table public.admission_lead_import_rows to service_role;

drop policy if exists admission_lead_import_rows_select on public.admission_lead_import_rows;
create policy admission_lead_import_rows_select
  on public.admission_lead_import_rows for select to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.admissions_can_access_import_batch(batch_id))
  );

-- INSERT / UPDATE batches: importer capability + own-batch for non–Lead-Ops.
drop policy if exists admission_lead_import_batches_insert on public.admission_lead_import_batches;
create policy admission_lead_import_batches_insert
  on public.admission_lead_import_batches for insert to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.operational_scope_visible(scope_id))
    and (select public.is_admissions_bulk_lead_importer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or (
        uploaded_by = (select auth.uid())
        and assignment_strategy = 'FIXED_STAFF'
        and fixed_assignee_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists admission_lead_import_batches_update on public.admission_lead_import_batches;
create policy admission_lead_import_batches_update
  on public.admission_lead_import_batches for update to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.operational_scope_visible(scope_id))
    and (select public.is_admissions_bulk_lead_importer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or uploaded_by = (select auth.uid())
    )
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.operational_scope_visible(scope_id))
    and (select public.is_admissions_bulk_lead_importer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or (
        uploaded_by = (select auth.uid())
        and assignment_strategy = 'FIXED_STAFF'
        and fixed_assignee_user_id = (select auth.uid())
      )
    )
  );

drop policy if exists admission_lead_import_rows_insert on public.admission_lead_import_rows;
create policy admission_lead_import_rows_insert
  on public.admission_lead_import_rows for insert to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.admissions_can_access_import_batch(batch_id))
  );

drop policy if exists admission_lead_import_rows_update on public.admission_lead_import_rows;
create policy admission_lead_import_rows_update
  on public.admission_lead_import_rows for update to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.admissions_can_access_import_batch(batch_id))
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.admissions_can_access_import_batch(batch_id))
  );

-- Staging storage remains path-scoped to {institution_id}/{auth.uid()}/...
drop policy if exists admissions_lead_import_staging_insert on storage.objects;
create policy admissions_lead_import_staging_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_bulk_lead_importer())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );

drop policy if exists admissions_lead_import_staging_select on storage.objects;
create policy admissions_lead_import_staging_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_bulk_lead_importer())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );

drop policy if exists admissions_lead_import_staging_delete on storage.objects;
create policy admissions_lead_import_staging_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_bulk_lead_importer())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );

-- Page RPC: preserve P0 pagination/scope semantics; scoped importers only own batches.
create or replace function public.get_admission_lead_import_page(
  p_batch_id uuid,
  p_institution_id uuid,
  p_page integer,
  p_page_size integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_institution uuid := public.current_app_user_institution_id();
  v_actor_class text;
  v_allowed_scopes uuid[];
  v_batch public.admission_lead_import_batches;
  v_page_size integer := case when p_page_size in (50, 100, 200) then p_page_size else 50 end;
  v_counts jsonb;
  v_total bigint;
  v_total_pages bigint;
  v_page integer;
  v_rows jsonb;
  v_is_ops boolean := public.is_admissions_lead_ops_manager();
begin
  if v_actor is null
     or v_institution is null
     or p_institution_id is distinct from v_institution
     or not public.current_app_user_is_active()
     or not public.is_admissions_bulk_lead_importer() then
    return null;
  end if;

  select b.*
    into v_batch
  from public.admission_lead_import_batches b
  where b.id = p_batch_id
    and b.institution_id = v_institution
    and b.archived_at is null
    and public.operational_scope_visible(b.scope_id)
    and (v_is_ops or b.uploaded_by = v_actor);

  if not found then
    return null;
  end if;

  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');

  select coalesce(array_agg(s.id), '{}'::uuid[])
    into v_allowed_scopes
  from public.data_scopes s
  where s.institution_id = v_institution
    and (
      (
        s.kind = 'TEST'
        and v_actor_class = 'TEST'
        and exists (
          select 1
          from public.data_scope_memberships m
          where m.scope_id = s.id
            and m.user_id = v_actor
        )
      )
      or (
        s.kind = 'REAL'
        and v_actor_class <> 'TEST'
        and (
          v_actor_class = 'UNKNOWN'
          or exists (
            select 1
            from public.data_scope_memberships m
            where m.scope_id = s.id
              and m.user_id = v_actor
          )
        )
      )
    );

  select
    jsonb_build_object(
      'total', c.total,
      'ready', c.ready,
      'needsReview', c.needs_review,
      'duplicates', c.duplicates,
      'matchedExisting', c.matched_existing,
      'invalid', c.invalid,
      'failed', c.failed,
      'accepted', c.accepted,
      'processed', c.processed,
      'assigned', c.assigned
    ),
    c.total
    into v_counts, v_total
  from (
    select
      count(*) as total,
      count(*) filter (where r.status = 'VALID') as ready,
      count(*) filter (where r.status = 'NEEDS_REVIEW') as needs_review,
      count(*) filter (
        where r.status = 'DUPLICATE'
           or (r.status = 'SKIPPED' and r.created_lead_id is not null)
      ) as duplicates,
      count(*) filter (
        where (r.status = 'DUPLICATE' and r.existing_lead_id is not null)
           or (r.status = 'SKIPPED' and r.created_lead_id is not null)
      ) as matched_existing,
      count(*) filter (where r.status = 'INVALID') as invalid,
      count(*) filter (where r.status = 'SKIPPED' and r.created_lead_id is null) as failed,
      count(*) filter (where r.status = 'ACCEPTED') as accepted,
      count(*) filter (where r.status in ('ACCEPTED', 'SKIPPED')) as processed,
      count(*) filter (where r.status = 'ACCEPTED' and r.assigned_to_user_id is not null) as assigned
    from public.admission_lead_import_rows r
    where r.batch_id = v_batch.id
      and r.institution_id = v_batch.institution_id
      and (
        (r.scope_id is null and v_actor_class <> 'TEST')
        or r.scope_id = any(v_allowed_scopes)
      )
  ) c;

  v_total_pages := (v_total + v_page_size - 1) / v_page_size;
  v_page := least(greatest(coalesce(p_page, 1), 1), greatest(1, v_total_pages))::integer;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.row_number), '[]'::jsonb)
    into v_rows
  from (
    select r.*
    from public.admission_lead_import_rows r
    where r.batch_id = v_batch.id
      and r.institution_id = v_batch.institution_id
      and (
        (r.scope_id is null and v_actor_class <> 'TEST')
        or r.scope_id = any(v_allowed_scopes)
      )
    order by r.row_number
    limit v_page_size
    offset (v_page - 1) * v_page_size
  ) r;

  return jsonb_build_object(
    'batch', to_jsonb(v_batch),
    'counts', v_counts,
    'page', v_page,
    'pageSize', v_page_size,
    'totalPages', v_total_pages,
    'rows', v_rows
  );
end;
$$;

revoke all on function public.get_admission_lead_import_page(uuid, uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.get_admission_lead_import_page(uuid, uuid, integer, integer)
  to authenticated;
