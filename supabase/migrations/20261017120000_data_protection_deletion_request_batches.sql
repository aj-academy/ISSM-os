-- Data Protection: deletion review batches + date-grouped staff listing.
-- Keeps one request row per lead. Batch is a parent for shared UX / decisions.
-- Approval remains governance only (no purge). Does not alter archive/restore RPCs.

-- ---------------------------------------------------------------------------
-- Batch reference counters — ISSM-DRB-{YYYY}-{000001}
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_deletion_batch_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint data_protection_drb_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint data_protection_drb_counters_value_check check (last_value >= 0)
);

alter table public.data_protection_deletion_batch_counters enable row level security;
alter table public.data_protection_deletion_batch_counters force row level security;
revoke all on table public.data_protection_deletion_batch_counters
  from public, anon, authenticated;

create or replace function public.data_protection_next_deletion_batch_reference(
  p_institution_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  if p_institution_id is null then
    raise exception 'DATA_PROTECTION_VALIDATION: institution is required';
  end if;

  insert into public.data_protection_deletion_batch_counters (
    institution_id, year_label, last_value, updated_at
  ) values (
    p_institution_id, v_year, 1, now()
  )
  on conflict (institution_id, year_label) do update
    set last_value = public.data_protection_deletion_batch_counters.last_value + 1,
        updated_at = now()
  returning last_value into v_next;

  return 'ISSM-DRB-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

revoke all on function public.data_protection_next_deletion_batch_reference(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Batches table
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_deletion_request_batches (
  id uuid primary key default gen_random_uuid(),
  batch_reference text not null,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  requested_by_user_id uuid not null references public.users (id) on delete restrict,
  common_reason text not null,
  status text not null default 'PENDING',
  requested_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_deletion_batches_reference_unique unique (batch_reference),
  constraint data_protection_deletion_batches_status_check check (
    status in (
      'PENDING',
      'PARTIALLY_REVIEWED',
      'APPROVED',
      'REJECTED',
      'COMPLETED_MIXED',
      'CANCELLED'
    )
  ),
  constraint data_protection_deletion_batches_reason_not_blank check (
    length(btrim(common_reason)) >= 10
  ),
  constraint data_protection_deletion_batches_reference_not_blank check (
    length(btrim(batch_reference)) > 0
  )
);

create index if not exists data_protection_deletion_batches_inst_status_idx
  on public.data_protection_deletion_request_batches (institution_id, status, requested_at desc);

create index if not exists data_protection_deletion_batches_requester_idx
  on public.data_protection_deletion_request_batches (requested_by_user_id, requested_at desc);

comment on table public.data_protection_deletion_request_batches is
  'Parent batch for multi-lead deletion review submissions. Child request rows remain authoritative.';

alter table public.data_protection_deletion_request_batches enable row level security;
alter table public.data_protection_deletion_request_batches force row level security;
revoke all on table public.data_protection_deletion_request_batches
  from public, anon, authenticated;

alter table public.data_protection_deletion_requests
  add column if not exists batch_id uuid
    references public.data_protection_deletion_request_batches (id) on delete set null;

create index if not exists data_protection_deletion_requests_batch_idx
  on public.data_protection_deletion_requests (batch_id)
  where batch_id is not null;

-- ---------------------------------------------------------------------------
-- Derive batch status from child request rows
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_refresh_deletion_batch_status(
  p_batch_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending integer := 0;
  v_approved integer := 0;
  v_rejected integer := 0;
  v_cancelled integer := 0;
  v_total integer := 0;
  v_status text;
begin
  if p_batch_id is null then
    return null;
  end if;

  select
    count(*) filter (where status = 'PENDING'),
    count(*) filter (where status = 'APPROVED'),
    count(*) filter (where status = 'REJECTED'),
    count(*) filter (where status = 'CANCELLED'),
    count(*)
  into v_pending, v_approved, v_rejected, v_cancelled, v_total
  from public.data_protection_deletion_requests
  where batch_id = p_batch_id;

  if v_total = 0 then
    v_status := 'CANCELLED';
  elsif v_pending = v_total then
    v_status := 'PENDING';
  elsif v_pending > 0 and (v_approved + v_rejected + v_cancelled) > 0 then
    v_status := 'PARTIALLY_REVIEWED';
  elsif v_approved = v_total then
    v_status := 'APPROVED';
  elsif v_rejected = v_total then
    v_status := 'REJECTED';
  elsif v_cancelled = v_total then
    v_status := 'CANCELLED';
  else
    v_status := 'COMPLETED_MIXED';
  end if;

  update public.data_protection_deletion_request_batches
  set status = v_status, updated_at = now()
  where id = p_batch_id;

  return v_status;
end;
$$;

revoke all on function public.data_protection_refresh_deletion_batch_status(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Institution timezone helper for civil date grouping
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_institution_timezone(
  p_institution_id uuid
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(btrim(i.timezone), ''),
    'Asia/Kolkata'
  )
  from public.institutions i
  where i.id = p_institution_id;
$$;

revoke all on function public.data_protection_institution_timezone(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Staff: date groups for archived leads
-- ---------------------------------------------------------------------------
create or replace function public.list_admissions_deleted_lead_date_groups(
  p_search text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_tz text;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 60);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  v_tz := public.data_protection_institution_timezone(v_inst);

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      (timezone(v_tz, a.deleted_at))::date as archived_date,
      a.lead_id,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.status
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by
          case r.status
            when 'PENDING' then 0
            when 'APPROVED' then 1
            when 'REJECTED' then 2
            else 3
          end,
          r.requested_at desc
        limit 1
      ) as latest_status,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or coalesce(a.deletion_reason, '') ilike v_like escape '\'
        or exists (
          select 1
          from public.data_protection_deletion_requests r
          left join public.data_protection_deletion_request_batches b on b.id = r.batch_id
          where r.target_lead_id = a.lead_id
            and (
              r.request_reference ilike v_like escape '\'
              or coalesce(b.batch_reference, '') ilike v_like escape '\'
            )
        )
      )
  ),
  grouped as (
    select
      archived_date,
      count(*)::int as archived_total,
      count(*) filter (
        where pending_id is null and eligibility = 'ELIGIBLE'
      )::int as awaiting_request,
      count(*) filter (where latest_status = 'PENDING')::int as pending_review,
      count(*) filter (where latest_status = 'APPROVED')::int as approved_count,
      count(*) filter (where latest_status = 'REJECTED')::int as rejected_count,
      count(*) filter (where latest_status = 'CANCELLED')::int as cancelled_count
    from base
    group by archived_date
  )
  select count(*) into v_total from grouped;

  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        archived_date::text as "archivedDate",
        archived_total as "archivedTotal",
        awaiting_request as "awaitingRequest",
        pending_review as "pendingReview",
        approved_count as "approved",
        rejected_count as "rejected",
        cancelled_count as "cancelled",
        row_number() over (order by archived_date desc) as ord
      from grouped
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'timezone', v_tz,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutionId', v_inst
  );
end;
$$;

revoke all on function public.list_admissions_deleted_lead_date_groups(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_lead_date_groups(text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Staff: leads inside one archived date
-- ---------------------------------------------------------------------------
create or replace function public.list_admissions_deleted_leads_for_date_group(
  p_archived_date date,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_tz text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_archived_date is null then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Archived date is required.',
      'total', 0,
      'limit', v_limit,
      'offset', v_offset,
      'items', '[]'::jsonb,
      'institutionId', v_inst
    );
  end if;

  v_tz := public.data_protection_institution_timezone(v_inst);

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      a.deletion_reason,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id,
      (
        select r.status
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by
          case r.status
            when 'PENDING' then 0
            when 'APPROVED' then 1
            when 'REJECTED' then 2
            else 3
          end,
          r.requested_at desc
        limit 1
      ) as review_status,
      (
        select b.batch_reference
        from public.data_protection_deletion_requests r
        join public.data_protection_deletion_request_batches b on b.id = r.batch_id
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
        order by r.requested_at desc
        limit 1
      ) as batch_reference
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and (timezone(v_tz, a.deleted_at))::date = p_archived_date
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or coalesce(a.deletion_reason, '') ilike v_like escape '\'
      )
  )
  select count(*) into v_total from base;

  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        source,
        deleted_at as "deletedAt",
        deleted_by_name as "deletedByName",
        deletion_reason as "deletionReason",
        eligibility,
        pending_reference as "pendingRequestReference",
        pending_request_id as "pendingRequestId",
        (pending_requester_id = auth.uid()) as "pendingIsOwn",
        review_status as "reviewStatus",
        batch_reference as "batchReference",
        (
          eligibility = 'ELIGIBLE'
          and pending_request_id is null
        ) as "selectable",
        row_number() over (order by deleted_at desc, lead_id asc) as ord
      from base
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'archivedDate', p_archived_date::text,
    'timezone', v_tz,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutionId', v_inst
  );
end;
$$;

revoke all on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Create batch + child requests
-- ---------------------------------------------------------------------------
create or replace function public.create_data_protection_deletion_request_batch(
  p_lead_ids uuid[],
  p_reason text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_correlation text;
  v_actor_role text;
  v_batch public.data_protection_deletion_request_batches%rowtype;
  v_lead_id uuid;
  v_ids uuid[] := coalesce(p_lead_ids, '{}'::uuid[]);
  v_unique uuid[];
  v_results jsonb := '[]'::jsonb;
  v_created integer := 0;
  v_duplicate integer := 0;
  v_failed integer := 0;
  v_creatable integer := 0;
  v_lead public.admission_leads%rowtype;
  v_eligibility text;
  v_existing public.data_protection_deletion_requests%rowtype;
  v_reference text;
  v_row public.data_protection_deletion_requests%rowtype;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if length(v_reason) < 10 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Provide a meaningful review reason (at least 10 characters).',
      'requestId', v_correlation
    );
  end if;

  if cardinality(v_ids) = 0 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Select at least one archived lead.',
      'requestId', v_correlation
    );
  end if;

  if cardinality(v_ids) > 50 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'You can submit at most 50 leads in one batch.',
      'requestId', v_correlation
    );
  end if;

  select coalesce(array_agg(distinct x), '{}'::uuid[])
  into v_unique
  from unnest(v_ids) as x
  where x is not null;

  if cardinality(v_unique) = 0 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Select at least one archived lead.',
      'requestId', v_correlation
    );
  end if;

  select count(*)::int into v_creatable
  from unnest(v_unique) as lid(id)
  where exists (
      select 1 from public.admission_leads l
      where l.id = lid.id and l.institution_id = v_inst
    )
    and public.data_protection_deletion_request_eligibility(lid.id) = 'ELIGIBLE'
    and not exists (
      select 1
      from public.data_protection_deletion_requests r
      where r.target_lead_id = lid.id
        and r.record_type = 'ADMISSIONS_LEAD'
        and r.status = 'PENDING'
    );

  if v_creatable = 0 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'No eligible leads remain to submit for review.',
      'requestId', v_correlation,
      'createdCount', 0,
      'duplicateCount', 0,
      'failedCount', cardinality(v_unique),
      'items', '[]'::jsonb,
      'purgeAuthorized', false
    );
  end if;

  v_actor_role := public.data_protection_actor_role_label();

  insert into public.data_protection_deletion_request_batches (
    batch_reference,
    institution_id,
    requested_by_user_id,
    common_reason,
    status,
    requested_at
  ) values (
    public.data_protection_next_deletion_batch_reference(v_inst),
    v_inst,
    auth.uid(),
    v_reason,
    'PENDING',
    now()
  )
  returning * into v_batch;

  foreach v_lead_id in array v_unique loop
    select * into v_lead
    from public.admission_leads
    where id = v_lead_id
      and institution_id = v_inst
    for update;

    if not found then
      v_failed := v_failed + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'leadId', v_lead_id, 'code', 'NOT_FOUND'
      ));
      continue;
    end if;

    v_eligibility := public.data_protection_deletion_request_eligibility(v_lead_id);
    if v_eligibility <> 'ELIGIBLE' then
      v_failed := v_failed + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'leadId', v_lead_id,
        'code', case when v_eligibility = 'LEAD_RESTORED' then 'LEAD_NOT_DELETED' else v_eligibility end
      ));
      continue;
    end if;

    select * into v_existing
    from public.data_protection_deletion_requests r
    where r.target_lead_id = v_lead_id
      and r.record_type = 'ADMISSIONS_LEAD'
      and r.status = 'PENDING'
    for update;

    if found then
      v_duplicate := v_duplicate + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'leadId', v_lead_id,
        'code', 'DUPLICATE_PENDING',
        'id', v_existing.id,
        'requestReference', v_existing.request_reference,
        'status', v_existing.status
      ));
      continue;
    end if;

    v_reference := public.data_protection_next_deletion_request_reference(v_inst);

    insert into public.data_protection_deletion_requests (
      request_reference,
      institution_id,
      record_type,
      target_lead_id,
      requester_user_id,
      request_reason,
      status,
      requested_at,
      batch_id
    ) values (
      v_reference,
      v_inst,
      'ADMISSIONS_LEAD',
      v_lead_id,
      auth.uid(),
      v_reason,
      'PENDING',
      now(),
      v_batch.id
    )
    returning * into v_row;

    perform public.data_protection_write_deletion_request_audit(
      v_inst,
      v_row.id,
      v_lead_id,
      'DELETION_REQUEST_CREATED',
      'CREATED',
      v_correlation,
      v_reason,
      v_actor_role,
      v_reference
    );

    v_created := v_created + 1;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'leadId', v_lead_id,
      'code', 'CREATED',
      'id', v_row.id,
      'requestReference', v_row.request_reference,
      'status', v_row.status
    ));
  end loop;

  if v_created = 0 then
    delete from public.data_protection_deletion_request_batches where id = v_batch.id;
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'No deletion review requests were created.',
      'requestId', v_correlation,
      'createdCount', 0,
      'duplicateCount', v_duplicate,
      'failedCount', v_failed,
      'items', v_results,
      'purgeAuthorized', false
    );
  end if;

  perform public.data_protection_refresh_deletion_batch_status(v_batch.id);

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
    v_inst,
    auth.uid(),
    v_actor_role,
    'DELETION_REQUEST_BATCH_CREATED',
    'DATA_PROTECTION_DELETION_BATCH',
    v_batch.id,
    jsonb_build_object(
      'batchReference', v_batch.batch_reference,
      'createdCount', v_created,
      'duplicateCount', v_duplicate,
      'failedCount', v_failed
    ),
    v_reason,
    v_correlation,
    jsonb_build_object('module', 'DATA_PROTECTION', 'phase', 2)
  );

  return jsonb_build_object(
    'code', 'CREATED',
    'requestId', v_correlation,
    'id', v_batch.id,
    'batchReference', v_batch.batch_reference,
    'status', 'PENDING',
    'createdCount', v_created,
    'duplicateCount', v_duplicate,
    'failedCount', v_failed,
    'items', v_results,
    'purgeAuthorized', false,
    'idempotent', false
  );
end;
$$;

revoke all on function public.create_data_protection_deletion_request_batch(uuid[], text, text)
  from public, anon, authenticated;
grant execute on function public.create_data_protection_deletion_request_batch(uuid[], text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- List batches
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_deletion_request_batches(
  p_search text default null,
  p_institution_id uuid default null,
  p_status text default 'ALL',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_is_writer boolean := public.is_admissions_leads_writer();
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or (not v_is_gsa and not v_is_writer) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not v_is_gsa and v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in (
    'ALL', 'PENDING', 'PARTIALLY_REVIEWED', 'APPROVED', 'REJECTED', 'COMPLETED_MIXED', 'CANCELLED'
  ) then
    v_status := 'ALL';
  end if;

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with scoped as (
    select
      b.*,
      i.name as institution_name,
      u.full_name as requester_name,
      (
        select count(*)::int
        from public.data_protection_deletion_requests r
        where r.batch_id = b.id
      ) as item_total,
      (
        select count(*)::int
        from public.data_protection_deletion_requests r
        where r.batch_id = b.id and r.status = 'PENDING'
      ) as pending_total
    from public.data_protection_deletion_request_batches b
    join public.institutions i on i.id = b.institution_id
    join public.users u on u.id = b.requested_by_user_id
    where (
      v_is_gsa
      or (
        b.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(b.requested_by_user_id, b.institution_id)
      )
    )
      and (not v_is_gsa or p_institution_id is null or b.institution_id = p_institution_id)
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (v_status = 'ALL' or b.status = v_status)
      and (
        v_like is null
        or b.batch_reference ilike v_like escape '\'
        or u.full_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
        or b.common_reason ilike v_like escape '\'
      )
  )
  select count(*) into v_total from scoped;

  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        id,
        batch_reference as "batchReference",
        institution_id as "institutionId",
        institution_name as "institutionName",
        requested_by_user_id as "requestedByUserId",
        requester_name as "requesterName",
        common_reason as "commonReason",
        status,
        requested_at as "requestedAt",
        item_total as "itemTotal",
        pending_total as "pendingTotal",
        row_number() over (order by requested_at desc, id asc) as ord
      from (
        select
          b.*,
          i.name as institution_name,
          u.full_name as requester_name,
          (
            select count(*)::int
            from public.data_protection_deletion_requests r
            where r.batch_id = b.id
          ) as item_total,
          (
            select count(*)::int
            from public.data_protection_deletion_requests r
            where r.batch_id = b.id and r.status = 'PENDING'
          ) as pending_total
        from public.data_protection_deletion_request_batches b
        join public.institutions i on i.id = b.institution_id
        join public.users u on u.id = b.requested_by_user_id
        where (
          v_is_gsa
          or (
            b.institution_id = v_inst
            and public.data_protection_can_view_deletion_request(b.requested_by_user_id, b.institution_id)
          )
        )
          and (not v_is_gsa or p_institution_id is null or b.institution_id = p_institution_id)
          and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
          and (v_status = 'ALL' or b.status = v_status)
          and (
            v_like is null
            or b.batch_reference ilike v_like escape '\'
            or u.full_name ilike v_like escape '\'
            or i.name ilike v_like escape '\'
            or b.common_reason ilike v_like escape '\'
          )
      ) scoped_inner
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'viewerIsGlobalSuperAdmin', v_is_gsa
  );
end;
$$;

revoke all on function public.list_data_protection_deletion_request_batches(text, uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_data_protection_deletion_request_batches(text, uuid, text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Get batch detail
-- ---------------------------------------------------------------------------
create or replace function public.get_data_protection_deletion_request_batch(
  p_batch_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_batch public.data_protection_deletion_request_batches%rowtype;
  v_institution_name text;
  v_requester_name text;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_batch_id is null then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select * into v_batch
  from public.data_protection_deletion_request_batches
  where id = p_batch_id;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if not public.data_protection_can_view_deletion_request(
    v_batch.requested_by_user_id,
    v_batch.institution_id
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  select i.name into v_institution_name
  from public.institutions i where i.id = v_batch.institution_id;

  select u.full_name into v_requester_name
  from public.users u where u.id = v_batch.requested_by_user_id;

  select coalesce(jsonb_agg(to_jsonb(row_item) order by row_item."requestedAt" asc), '[]'::jsonb)
  into v_items
  from (
    select
      r.id,
      r.request_reference as "requestReference",
      r.target_lead_id as "leadId",
      l.lead_number as "leadNumber",
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as "displayName",
      a.deletion_reason as "deletionReason",
      a.deleted_at as "deletedAt",
      r.status,
      r.request_reason as "requestReason",
      r.decision_reason as "decisionReason",
      r.requested_at as "requestedAt",
      r.reviewed_at as "reviewedAt",
      public.data_protection_deletion_request_eligibility(r.target_lead_id) as eligibility,
      (
        v_is_gsa
        and r.status = 'PENDING'
        and r.requester_user_id is distinct from auth.uid()
        and public.data_protection_deletion_request_eligibility(r.target_lead_id) = 'ELIGIBLE'
      ) as "decisionEligible"
    from public.data_protection_deletion_requests r
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    where r.batch_id = p_batch_id
  ) row_item;

  return jsonb_build_object(
    'code', 'OK',
    'id', v_batch.id,
    'batchReference', v_batch.batch_reference,
    'institutionId', v_batch.institution_id,
    'institutionName', v_institution_name,
    'requestedByUserId', v_batch.requested_by_user_id,
    'requesterName', v_requester_name,
    'commonReason', v_batch.common_reason,
    'status', v_batch.status,
    'requestedAt', v_batch.requested_at,
    'itemTotal', jsonb_array_length(v_items),
    'pendingTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      where r.batch_id = p_batch_id and r.status = 'PENDING'
    ),
    'approvedTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      where r.batch_id = p_batch_id and r.status = 'APPROVED'
    ),
    'rejectedTotal', (
      select count(*)::int
      from public.data_protection_deletion_requests r
      where r.batch_id = p_batch_id and r.status = 'REJECTED'
    ),
    'items', v_items,
    'viewerIsGlobalSuperAdmin', v_is_gsa,
    'purgeAuthorized', false
  );
end;
$$;

revoke all on function public.get_data_protection_deletion_request_batch(uuid)
  from public, anon, authenticated;
grant execute on function public.get_data_protection_deletion_request_batch(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Decide batch items (approve / reject selected or all eligible pending)
-- ---------------------------------------------------------------------------
create or replace function public.decide_data_protection_deletion_request_batch(
  p_batch_id uuid,
  p_decision text,
  p_request_ids uuid[] default null,
  p_decision_reason text default null,
  p_confirm_batch_reference text default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.data_protection_deletion_request_batches%rowtype;
  v_decision text := upper(btrim(coalesce(p_decision, '')));
  v_reason text := btrim(coalesce(p_decision_reason, ''));
  v_confirm text := btrim(coalesce(p_confirm_batch_reference, ''));
  v_correlation text;
  v_targets uuid[];
  v_request_id uuid;
  v_row public.data_protection_deletion_requests%rowtype;
  v_eligibility text;
  v_results jsonb := '[]'::jsonb;
  v_approved integer := 0;
  v_rejected integer := 0;
  v_skipped integer := 0;
  v_lock_key bigint;
  v_lead_deleted_at timestamptz;
  v_lead_status text;
  v_converted_app uuid;
  v_converted_applicant uuid;
  v_batch_status text;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if v_decision not in ('APPROVE', 'REJECT') then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Decision must be APPROVE or REJECT.',
      'requestId', v_correlation
    );
  end if;

  if length(v_reason) < 10 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Provide a review reason (at least 10 characters).',
      'requestId', v_correlation
    );
  end if;

  if p_batch_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  select * into v_batch
  from public.data_protection_deletion_request_batches
  where id = p_batch_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_decision = 'APPROVE' and v_confirm is distinct from v_batch.batch_reference then
    return jsonb_build_object(
      'code', 'CONFIRMATION_MISMATCH',
      'requestId', v_correlation,
      'batchReference', v_batch.batch_reference
    );
  end if;

  if p_request_ids is null or cardinality(p_request_ids) = 0 then
    select coalesce(array_agg(r.id), '{}'::uuid[])
    into v_targets
    from public.data_protection_deletion_requests r
    where r.batch_id = p_batch_id
      and r.status = 'PENDING';
  else
    select coalesce(array_agg(distinct x), '{}'::uuid[])
    into v_targets
    from unnest(p_request_ids) as x
    where x is not null;
  end if;

  foreach v_request_id in array v_targets loop
    v_lock_key := hashtext('dp-dr-approve:' || v_request_id::text);
    perform pg_advisory_xact_lock(v_lock_key);

    select * into v_row
    from public.data_protection_deletion_requests
    where id = v_request_id
      and batch_id = p_batch_id
    for update;

    if not found then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_request_id, 'code', 'NOT_FOUND'
      ));
      continue;
    end if;

    if v_decision = 'APPROVE' and v_row.status = 'APPROVED' then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'ALREADY_APPROVED',
        'status', v_row.status,
        'idempotent', true
      ));
      continue;
    end if;

    if v_decision = 'REJECT' and v_row.status = 'REJECTED' then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'ALREADY_REJECTED',
        'status', v_row.status,
        'idempotent', true
      ));
      continue;
    end if;

    if v_row.status <> 'PENDING' then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'INVALID_STATE',
        'status', v_row.status
      ));
      continue;
    end if;

    if v_row.requester_user_id = auth.uid() then
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'SELF_DECISION_DENIED'
      ));
      continue;
    end if;

    if v_decision = 'APPROVE' then
      v_eligibility := public.data_protection_deletion_request_eligibility(v_row.target_lead_id);
      if v_eligibility <> 'ELIGIBLE' then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_array(jsonb_build_object(
          'id', v_row.id,
          'requestReference', v_row.request_reference,
          'code', v_eligibility,
          'status', v_row.status
        ));
        continue;
      end if;

      select l.deleted_at, l.status, l.converted_application_id, l.converted_applicant_id
      into v_lead_deleted_at, v_lead_status, v_converted_app, v_converted_applicant
      from public.admission_leads l
      where l.id = v_row.target_lead_id
      for update;

      update public.data_protection_deletion_requests
      set
        status = 'APPROVED',
        reviewer_user_id = auth.uid(),
        reviewed_at = now(),
        decision_reason = v_reason,
        updated_at = now()
      where id = v_row.id
      returning * into v_row;

      perform public.data_protection_write_deletion_request_audit(
        v_row.institution_id,
        v_row.id,
        v_row.target_lead_id,
        'DELETION_REQUEST_APPROVED',
        'APPROVED',
        v_correlation,
        v_reason,
        'GLOBAL_SUPER_ADMIN',
        v_row.request_reference
      );

      if exists (
        select 1
        from public.admission_leads l
        where l.id = v_row.target_lead_id
          and (
            l.deleted_at is distinct from v_lead_deleted_at
            or l.status is distinct from v_lead_status
            or l.converted_application_id is distinct from v_converted_app
            or l.converted_applicant_id is distinct from v_converted_applicant
          )
      ) then
        raise exception 'DATA_PROTECTION_INVARIANT: approval must not mutate lead rows';
      end if;

      v_approved := v_approved + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'APPROVED',
        'status', v_row.status,
        'purgeAuthorized', false
      ));
    else
      update public.data_protection_deletion_requests
      set
        status = 'REJECTED',
        reviewer_user_id = auth.uid(),
        reviewed_at = now(),
        decision_reason = v_reason,
        updated_at = now()
      where id = v_row.id
      returning * into v_row;

      perform public.data_protection_write_deletion_request_audit(
        v_row.institution_id,
        v_row.id,
        v_row.target_lead_id,
        'DELETION_REQUEST_REJECTED',
        'REJECTED',
        v_correlation,
        v_reason,
        'GLOBAL_SUPER_ADMIN',
        v_row.request_reference
      );

      v_rejected := v_rejected + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'id', v_row.id,
        'requestReference', v_row.request_reference,
        'code', 'REJECTED',
        'status', v_row.status,
        'purgeAuthorized', false
      ));
    end if;
  end loop;

  v_batch_status := public.data_protection_refresh_deletion_batch_status(p_batch_id);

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
    v_batch.institution_id,
    auth.uid(),
    'GLOBAL_SUPER_ADMIN',
    'DELETION_REQUEST_BATCH_DECIDED',
    'DATA_PROTECTION_DELETION_BATCH',
    v_batch.id,
    jsonb_build_object(
      'decision', v_decision,
      'approvedCount', v_approved,
      'rejectedCount', v_rejected,
      'skippedCount', v_skipped,
      'batchStatus', v_batch_status
    ),
    v_reason,
    v_correlation,
    jsonb_build_object('module', 'DATA_PROTECTION', 'phase', 2)
  );

  return jsonb_build_object(
    'code', 'OK',
    'requestId', v_correlation,
    'id', v_batch.id,
    'batchReference', v_batch.batch_reference,
    'status', v_batch_status,
    'approvedCount', v_approved,
    'rejectedCount', v_rejected,
    'skippedCount', v_skipped,
    'items', v_results,
    'purgeAuthorized', false,
    'idempotent', false
  );
end;
$$;

revoke all on function public.decide_data_protection_deletion_request_batch(
  uuid, text, uuid[], text, text, text
) from public, anon, authenticated;
grant execute on function public.decide_data_protection_deletion_request_batch(
  uuid, text, uuid[], text, text, text
) to authenticated;
