-- Fix CTE scope bugs in deleted-lead date-group RPCs.
-- PostgreSQL WITH clauses apply to a single statement only; the prior bodies
-- selected count from the CTE then selected items from the same CTE in a
-- second statement, which raises "relation does not exist" and leaves the
-- Admissions deletion date-group UI empty.
-- Forward-only. QA + production-safe CREATE OR REPLACE. No data mutation.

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
  v_result jsonb;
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
        or a.lead_number ilike v_like escape E'\\'
        or a.display_name ilike v_like escape E'\\'
        or coalesce(a.deletion_reason, '') ilike v_like escape E'\\'
        or exists (
          select 1
          from public.data_protection_deletion_requests r
          left join public.data_protection_deletion_request_batches b on b.id = r.batch_id
          where r.target_lead_id = a.lead_id
            and (
              r.request_reference ilike v_like escape E'\\'
              or coalesce(b.batch_reference, '') ilike v_like escape E'\\'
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
  ),
  counted as (
    select count(*)::int as total from grouped
  ),
  page_rows as (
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
  )
  select jsonb_build_object(
    'code', 'OK',
    'timezone', v_tz,
    'total', (select total from counted),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce(
      (
        select jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord)
        from page_rows
        where page_rows.ord > v_offset
          and page_rows.ord <= v_offset + v_limit
      ),
      '[]'::jsonb
    ),
    'institutionId', v_inst
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.list_admissions_deleted_lead_date_groups(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_lead_date_groups(text, integer, integer)
  to authenticated;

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
  v_result jsonb;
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
        or a.lead_number ilike v_like escape E'\\'
        or a.display_name ilike v_like escape E'\\'
        or coalesce(a.deletion_reason, '') ilike v_like escape E'\\'
      )
  ),
  counted as (
    select count(*)::int as total from base
  ),
  page_rows as (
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
  )
  select jsonb_build_object(
    'code', 'OK',
    'archivedDate', p_archived_date::text,
    'timezone', v_tz,
    'total', (select total from counted),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce(
      (
        select jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord)
        from page_rows
        where page_rows.ord > v_offset
          and page_rows.ord <= v_offset + v_limit
      ),
      '[]'::jsonb
    ),
    'institutionId', v_inst
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer)
  to authenticated;

comment on function public.list_admissions_deleted_lead_date_groups(text, integer, integer) is
  'Institution-scoped archived-lead date groups for deletion review. Single-statement CTE aggregation.';
comment on function public.list_admissions_deleted_leads_for_date_group(date, text, integer, integer) is
  'Institution-scoped archived leads for one archived date. Single-statement CTE pagination.';
