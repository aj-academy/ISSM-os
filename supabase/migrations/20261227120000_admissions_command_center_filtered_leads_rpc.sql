-- ISSM OS — Command Center filtered lead population in bounded SECURITY INVOKER pages.
-- Replaces authenticated 500-row OFFSET pages under per-row lead RLS.
-- Keyset pages keep large lead populations under the 8s authenticated timeout.
-- Does not change Lead Desk, RLS policies, grants to anon, or statement timeouts.
-- Production apply requires explicit approval. Do not add this file to the
-- Production allowlist until that approval is recorded.

begin;

drop function if exists public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean
);

create or replace function public.command_center_list_filtered_leads(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_lead_statuses text[] default null,
  p_sources text[] default null,
  p_vendor_ids uuid[] default null,
  p_counsellor_ids uuid[] default null,
  p_unassigned boolean default false,
  p_programme_ids uuid[] default null,
  p_programme_offering_ids uuid[] default null,
  p_cycle_offering_ids uuid[] default null,
  p_cycle_filter_active boolean default false,
  p_limit integer default 2000,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_institution_id uuid;
  v_rows jsonb;
  v_limit integer := greatest(1, least(coalesce(p_limit, 2000), 2000));
begin
  if v_uid is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.' using errcode = '42501';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    raise exception 'ADMISSIONS_FORBIDDEN: No active institution.' using errcode = '42501';
  end if;

  if coalesce(p_cycle_filter_active, false)
     and (p_cycle_offering_ids is null or cardinality(p_cycle_offering_ids) = 0) then
    return '[]'::jsonb;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', lead_row.id,
        'status', lead_row.status,
        'source', lead_row.source,
        'primary_source_id', lead_row.primary_source_id,
        'assigned_to_user_id', lead_row.assigned_to_user_id,
        'programme_id', lead_row.programme_id,
        'admission_program_offering_id', lead_row.admission_program_offering_id,
        'created_at', lead_row.created_at,
        'converted_application_id', lead_row.converted_application_id,
        'next_follow_up_at', lead_row.next_follow_up_at
      )
      order by lead_row.created_at desc, lead_row.id desc
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      lead_row.id,
      lead_row.status,
      lead_row.source,
      lead_row.primary_source_id,
      lead_row.assigned_to_user_id,
      lead_row.programme_id,
      lead_row.admission_program_offering_id,
      lead_row.created_at,
      lead_row.converted_application_id,
      lead_row.next_follow_up_at
    from public.admission_leads lead_row
    where lead_row.institution_id = v_institution_id
      and lead_row.deleted_at is null
      and (p_from is null or lead_row.created_at >= p_from)
      and (p_to is null or lead_row.created_at <= p_to)
      and (
        p_lead_statuses is null
        or cardinality(p_lead_statuses) = 0
        or lead_row.status = any (p_lead_statuses)
      )
      and (
        p_sources is null
        or cardinality(p_sources) = 0
        or lead_row.source = any (p_sources)
      )
      and (
        p_vendor_ids is null
        or cardinality(p_vendor_ids) = 0
        or lead_row.primary_source_id = any (p_vendor_ids)
      )
      and (
        (
          (p_counsellor_ids is null or cardinality(p_counsellor_ids) = 0)
          and not coalesce(p_unassigned, false)
        )
        or (
          p_counsellor_ids is not null
          and cardinality(p_counsellor_ids) > 0
          and lead_row.assigned_to_user_id = any (p_counsellor_ids)
        )
        or (
          coalesce(p_unassigned, false)
          and lead_row.assigned_to_user_id is null
        )
      )
      and (
        p_programme_ids is null
        or cardinality(p_programme_ids) = 0
        or lead_row.programme_id = any (p_programme_ids)
        or (
          p_programme_offering_ids is not null
          and cardinality(p_programme_offering_ids) > 0
          and lead_row.admission_program_offering_id = any (p_programme_offering_ids)
        )
      )
      and (
        not coalesce(p_cycle_filter_active, false)
        or lead_row.admission_program_offering_id = any (p_cycle_offering_ids)
      )
      and (
        p_after_created_at is null
        or lead_row.created_at < p_after_created_at
        or (
          lead_row.created_at = p_after_created_at
          and p_after_id is not null
          and lead_row.id < p_after_id
        )
      )
    order by lead_row.created_at desc, lead_row.id desc
    limit v_limit
  ) lead_row;

  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

revoke all on function public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean, integer, timestamptz, uuid
) from public, anon;
grant execute on function public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean, integer, timestamptz, uuid
) to authenticated;

comment on function public.command_center_list_filtered_leads(
  timestamptz, timestamptz, text[], text[], uuid[], uuid[], boolean, uuid[], uuid[], uuid[], boolean, integer, timestamptz, uuid
) is
  'SECURITY INVOKER Command Center lead population in keyset pages. RLS, counsellor visibility, and REAL/TEST scope stay on. Returns the compact lead rows the dashboard already aggregates in application code.';

commit;
