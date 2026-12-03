-- P0 Bulk Import Hotfix:
-- 1. Optimize public.get_admission_lead_import_page to eliminate redundant per-row RLS
--    authorization overhead (57014 statement timeout on 5k-20k staged rows) while preserving
--    explicit actor, active-user, institution, lead-ops manager, unarchived-batch, and
--    REAL/TEST operational scope checks.
-- 2. Apply InitPlan wrapping to admission_lead_import_rows_select / batches_select without
--    weakening RLS, so CSV exports and optional-field review also stay fast.
-- 3. Provision private staging storage bucket `admissions-lead-import-staging` (25 MB limit)
--    for hosting-compatible direct uploads up to 20,000 rows / 25 MB.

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
begin
  -- Explicit actor, active-user, institution, and Admissions Lead Ops authorization.
  if v_actor is null
     or v_institution is null
     or p_institution_id is distinct from v_institution
     or not public.current_app_user_is_active()
     or not public.is_admissions_lead_ops_manager() then
    return null;
  end if;

  -- Verify batch belongs to institution, is not archived, and is visible in actor REAL/TEST scope.
  select b.*
    into v_batch
  from public.admission_lead_import_batches b
  where b.id = p_batch_id
    and b.institution_id = v_institution
    and b.archived_at is null
    and public.operational_scope_visible(b.scope_id);

  if not found then
    return null;
  end if;

  -- Precompute the actor's visible operational scopes ONCE for the entire batch scan.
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

-- InitPlan optimization on SELECT RLS policies (preserves exact RLS semantics).
drop policy if exists admission_lead_import_batches_select on public.admission_lead_import_batches;
create policy admission_lead_import_batches_select
  on public.admission_lead_import_batches for select to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (
      (select public.is_admissions_lead_ops_manager())
      or (select public.is_admissions_leads_reader())
    )
  );

drop policy if exists admission_lead_import_rows_select on public.admission_lead_import_rows;
create policy admission_lead_import_rows_select
  on public.admission_lead_import_rows for select to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (
      (select public.is_admissions_lead_ops_manager())
      or (select public.is_admissions_leads_reader())
    )
  );

drop policy if exists admission_lead_import_rows_insert on public.admission_lead_import_rows;
create policy admission_lead_import_rows_insert
  on public.admission_lead_import_rows for insert to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

drop policy if exists admission_lead_import_rows_update on public.admission_lead_import_rows;
create policy admission_lead_import_rows_update
  on public.admission_lead_import_rows for update to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_lead_ops_manager())
  );

-- Private staging bucket for Admissions bulk lead imports up to 25 MB / 20,000 rows.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admissions-lead-import-staging',
  'admissions-lead-import-staging',
  false,
  26214400,
  array[
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream'
  ]::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Path convention: {institution_id}/{user_id}/{uuid}-{filename}
drop policy if exists admissions_lead_import_staging_insert on storage.objects;
create policy admissions_lead_import_staging_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_lead_ops_manager())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );

drop policy if exists admissions_lead_import_staging_select on storage.objects;
create policy admissions_lead_import_staging_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_lead_ops_manager())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );

drop policy if exists admissions_lead_import_staging_delete on storage.objects;
create policy admissions_lead_import_staging_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'admissions-lead-import-staging'
    and (select public.is_admissions_lead_ops_manager())
    and (storage.foldername(name))[1] = (select public.current_app_user_institution_id()::text)
    and (storage.foldername(name))[2] = (select auth.uid()::text)
  );
