alter table public.admission_lead_import_batches
  add column archived_at timestamptz;

-- Preserve access to historical attribution while preventing archived batches
-- and their staging rows from being edited through the authenticated API.
create policy admission_lead_import_batches_update_unarchived
  on public.admission_lead_import_batches as restrictive for update to authenticated
  using (archived_at is null) with check (archived_at is null);

create policy admission_lead_import_batches_insert_preview
  on public.admission_lead_import_batches as restrictive for insert to authenticated
  with check (
    archived_at is null and status = 'PREVIEWED'
    and confirmed_at is null and confirmed_by is null
  );

create policy admission_lead_import_rows_update_unarchived
  on public.admission_lead_import_rows as restrictive for update to authenticated
  using (exists (
    select 1 from public.admission_lead_import_batches b
    where b.id = batch_id and b.institution_id = admission_lead_import_rows.institution_id
      and b.archived_at is null
  ));

create policy admission_lead_import_rows_insert_unarchived
  on public.admission_lead_import_rows as restrictive for insert to authenticated
  with check (exists (
    select 1 from public.admission_lead_import_batches b
    where b.id = batch_id and b.institution_id = admission_lead_import_rows.institution_id
      and b.archived_at is null
  ));

-- Confirmation and recovery are the only client status transitions. Protect
-- the worker's active state and the confirmation evidence used for retention.
create function public.guard_admission_lead_import_batch_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if old.status = 'PREVIEWED' and new.status = 'IMPORTING'
    and new.confirmed_at is not null and new.confirmed_by = auth.uid() then
    return new;
  end if;

  if old.status = 'IMPORTING'
    or new.confirmed_at is distinct from old.confirmed_at
    or new.confirmed_by is distinct from old.confirmed_by
    or (new.status is distinct from old.status and not (
      old.status = 'FAILED' and old.failure_message is not distinct from 'STALE_IMPORTING'
      and new.status = 'PREVIEWED'
    )) then
    raise exception 'Invalid import batch update.' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_admission_lead_import_batch_update() from public, anon, authenticated;

create trigger guard_admission_lead_import_batch_update
  before update on public.admission_lead_import_batches
  for each row execute function public.guard_admission_lead_import_batch_update();

-- One snapshot for both the scoped totals and the requested page. The unique
-- index on (batch_id, row_number) supplies deterministic row order.
create function public.get_admission_lead_import_page(
  p_batch_id uuid, p_institution_id uuid, p_page integer, p_page_size integer
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'batch', to_jsonb(b),
    'counts', to_jsonb(counts),
    'page', paging.page,
    'pageSize', sizing.page_size,
    'totalPages', paging.total_pages,
    'rows', coalesce(page_rows.rows, '[]'::jsonb)
  )
  from public.admission_lead_import_batches b
  cross join lateral (
    select count(*) as total,
      count(*) filter (where r.status = 'VALID') as ready,
      count(*) filter (where r.status = 'NEEDS_REVIEW') as "needsReview",
      count(*) filter (where r.status = 'DUPLICATE' or
        (r.status = 'SKIPPED' and r.created_lead_id is not null)) as duplicates,
      count(*) filter (where (r.status = 'DUPLICATE' and r.existing_lead_id is not null) or
        (r.status = 'SKIPPED' and r.created_lead_id is not null)) as "matchedExisting",
      count(*) filter (where r.status = 'INVALID') as invalid,
      count(*) filter (where r.status = 'SKIPPED' and r.created_lead_id is null) as failed,
      count(*) filter (where r.status = 'ACCEPTED') as accepted,
      count(*) filter (where r.status in ('ACCEPTED', 'SKIPPED')) as processed,
      count(*) filter (where r.status = 'ACCEPTED' and r.assigned_to_user_id is not null) as assigned
    from public.admission_lead_import_rows r
    where r.batch_id = b.id and r.institution_id = b.institution_id
  ) counts
  cross join lateral (
    select case when p_page_size in (50, 100, 200) then p_page_size else 50 end as page_size
  ) sizing
  cross join lateral (
    select least(greatest(p_page, 1), greatest(1, (counts.total + sizing.page_size - 1) / sizing.page_size)) as page,
      (counts.total + sizing.page_size - 1) / sizing.page_size as total_pages
  ) paging
  cross join lateral (
    select jsonb_agg(to_jsonb(r) order by r.row_number) as rows
    from (
      select * from public.admission_lead_import_rows r
      where r.batch_id = b.id and r.institution_id = b.institution_id
      order by r.row_number
      limit sizing.page_size offset (paging.page - 1) * sizing.page_size
    ) r
  ) page_rows
  where b.id = p_batch_id and b.institution_id = p_institution_id
    and b.archived_at is null and public.is_admissions_lead_ops_manager();
$$;

revoke all on function public.get_admission_lead_import_page(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.get_admission_lead_import_page(uuid, uuid, integer, integer) to authenticated;

create function public.delete_admission_lead_import_batches(
  p_batch_ids uuid[], p_reason text, p_confirmed boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_institution uuid := public.current_app_user_institution_id();
  v_actor_role text;
  v_staff_role text;
  v_reason text := nullif(btrim(p_reason, E' \t\n\r'), '');
  v_ids uuid[];
  v_batch public.admission_lead_import_batches;
  v_now timestamptz := now();
  v_count integer;
  v_row_count bigint;
  v_purge boolean;
begin
  if v_actor is null or v_institution is null or not public.is_admissions_lead_ops_manager() then
    raise exception 'Import history deletion requires an administrator.' using errcode = '42501';
  end if;

  select m.role_code into v_staff_role
  from public.admissions_staff_memberships m
  where m.institution_id = v_institution and m.user_id = v_actor and m.status = 'ACTIVE';

  v_actor_role := case
    when v_staff_role = 'COUNSELLOR' then null
    when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN'
    when public.is_admissions_module_admin() then 'MODULE_ADMIN'
    when v_staff_role = 'ADMISSIONS_ADMIN' then 'ADMISSIONS_ADMIN'
  end;

  if v_actor_role is null then
    raise exception 'Import history deletion requires an administrator.' using errcode = '42501';
  end if;

  if p_confirmed is distinct from true or v_reason is null or length(v_reason) > 500
    or coalesce(cardinality(p_batch_ids), 0) not between 1 and 50
    or array_position(p_batch_ids, null) is not null then
    raise exception 'Select batches, confirm deletion, and provide a reason.' using errcode = '22023';
  end if;

  select array_agg(distinct id order by id) into v_ids from unnest(p_batch_ids) as ids(id);

  -- Claim the same batch rows as import confirmation and worker leases. Every
  -- selected batch must be visible and eligible or the transaction rolls back.
  perform 1
  from public.admission_lead_import_batches b
  where b.id = any(v_ids) and b.institution_id = v_institution and b.archived_at is null
    and public.operational_scope_visible(b.scope_id)
  order by b.id for update of b;

  get diagnostics v_count = row_count;
  if v_count <> cardinality(v_ids) then
    raise exception 'An import batch was not found.' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.admission_lead_import_batches b
    where b.id = any(v_ids) and (b.status = 'IMPORTING' or b.lease_expires_at > v_now)
  ) then
    raise exception 'Imports in progress cannot be deleted.' using errcode = '55000';
  end if;

  for v_batch in select b.* from public.admission_lead_import_batches b where b.id = any(v_ids)
  loop
    select count(*) into v_row_count from public.admission_lead_import_rows r
    where r.batch_id = v_batch.id and r.institution_id = v_institution;

    v_purge := v_batch.status = 'PREVIEWED' and v_batch.confirmed_at is null
      and v_batch.confirmed_by is null and v_batch.processed_rows = 0 and v_batch.accepted_rows = 0
      and not exists (
        select 1 from public.admission_lead_import_rows r
        where r.batch_id = v_batch.id and (r.status in ('ACCEPTED', 'SKIPPED') or r.created_lead_id is not null)
      )
      and not exists (
        select 1 from public.admission_lead_assignment_events e where e.import_batch_id = v_batch.id
      )
      and not exists (
        select 1 from public.admission_lead_source_attributions a where a.import_batch_id = v_batch.id
      )
      and not exists (
        select 1 from public.admission_lead_duplicate_submissions d where d.import_batch_id = v_batch.id
      );

    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason, created_at
    ) values (
      v_institution, v_actor, v_actor_role, 'LEAD_IMPORT_HISTORY_DELETED', 'ADMISSION_LEAD_IMPORT_BATCH', v_batch.id,
      jsonb_build_object('status', v_batch.status, 'row_count', v_row_count),
      jsonb_build_object('archived', not v_purge, 'deleted_at', v_now), v_reason, v_now
    );

    if v_purge then
      -- The batch FK cascades to its unprocessed staging rows.
      delete from public.admission_lead_import_batches where id = v_batch.id;
    else
      update public.admission_lead_import_batches set archived_at = v_now where id = v_batch.id;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke delete on public.admission_lead_import_batches, public.admission_lead_import_rows from public, anon, authenticated;
revoke all on function public.delete_admission_lead_import_batches(uuid[], text, boolean) from public, anon, authenticated;
grant execute on function public.delete_admission_lead_import_batches(uuid[], text, boolean) to authenticated;
