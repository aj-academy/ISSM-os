-- ISSM College OS
-- Environment-neutral single-pass aggregation RPCs for the Admissions Lead Desk.
--
-- Scope:
--   1. public.admissions_count_lead_queues_filtered(...)
--      Replaces 8 sequential queue count queries on /admissions/leads with ONE
--      single-pass COUNT(*) FILTER (...) aggregation using the exact same
--      filters and visibility rules as listLeads.
--   2. public.admissions_staff_active_lead_counts(p_user_ids uuid[])
--      Replaces fetching raw admission_leads rows into Node memory inside
--      listAssignableLeadStaff() with ONE grouped server-side count query.
--
-- Environment & Security Compatibility (QA + Production):
--   - Both RPCs are SECURITY INVOKER so PostgreSQL automatically enforces
--     whatever RLS policies exist in the target environment (QA's counsellor-scope
--     + operational_scope_guard, or Production's institution-wide reader policy).
--   - Neither RPC references QA-only columns (e.g., scope_id) or modifies any
--     existing table, policy, or data.
--   - Revokes PUBLIC / anon EXECUTE in the same transaction; grants to authenticated only.

begin;

-- ---------------------------------------------------------------------------
-- 1. Single-pass filtered queue counts for Lead Desk summary cards
-- ---------------------------------------------------------------------------
create or replace function public.admissions_count_lead_queues_filtered(
  p_today_start timestamptz,
  p_today_end timestamptz,
  p_lead_ids uuid[] default null,
  p_assigned_to_user_ids uuid[] default null,
  p_statuses text[] default null,
  p_sources text[] default null,
  p_closing_source_id uuid default null,
  p_programme_ids uuid[] default null,
  p_journey text default 'ALL',
  p_campaign text default null,
  p_created_from timestamptz default null,
  p_created_to timestamptz default null,
  p_activity_from timestamptz default null,
  p_activity_to timestamptz default null,
  p_follow_up_from timestamptz default null,
  p_follow_up_to timestamptz default null,
  p_follow_up_due text default 'ALL',
  p_search text default null,
  p_mine boolean default false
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
  v_has_counsellor_membership boolean;
  v_counsellor_scoped boolean;
  v_campaign text := nullif(btrim(p_campaign), '');
  v_search text := nullif(btrim(p_search), '');
  v_journey text := upper(coalesce(nullif(btrim(p_journey), ''), 'ALL'));
  v_follow_up_due text := upper(coalesce(nullif(btrim(p_follow_up_due), ''), 'ALL'));
  v_result jsonb;
begin
  if v_uid is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.' using errcode = '42501';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    raise exception 'ADMISSIONS_FORBIDDEN: No active institution.' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = v_uid
      and m.institution_id = v_institution_id
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) into v_has_counsellor_membership;

  v_counsellor_scoped := v_has_counsellor_membership or (not public.is_admissions_lead_ops_manager());

  with base as (
    select
      l.status,
      l.assigned_to_user_id,
      l.next_follow_up_at,
      -- Whether row matches owner filter (used by ALL/QUALIFIED/CONVERTED/NEEDS_FOLLOW_UP/OVERDUE;
      -- ignored by MY/UNASSIGNED/ASSIGNED cards so switching owner-based queues stays accurate).
      (
        v_counsellor_scoped
        or (
          (not coalesce(p_mine, false) or l.assigned_to_user_id = v_uid)
          and (
            p_assigned_to_user_ids is null
            or cardinality(p_assigned_to_user_ids) = 0
            or l.assigned_to_user_id = any(p_assigned_to_user_ids)
          )
        )
      ) as matches_owner,
      -- Whether row matches active status filter (used by ALL/MY/ASSIGNED/NEEDS_FOLLOW_UP/OVERDUE;
      -- overridden by QUALIFIED/CONVERTED/UNASSIGNED queue definitions).
      (
        p_statuses is null
        or cardinality(p_statuses) = 0
        or l.status = any(p_statuses)
      ) as matches_status,
      -- Whether row matches active followUpDue filter.
      (
        v_follow_up_due = 'ALL'
        or (
          v_follow_up_due = 'OVERDUE'
          and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
          and l.next_follow_up_at is not null
          and l.next_follow_up_at < p_today_start
        )
        or (
          v_follow_up_due = 'TODAY'
          and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
          and l.next_follow_up_at is not null
          and l.next_follow_up_at >= p_today_start
          and l.next_follow_up_at <= p_today_end
        )
        or (
          v_follow_up_due = 'UPCOMING'
          and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
          and l.next_follow_up_at is not null
          and l.next_follow_up_at > p_today_end
        )
      ) as matches_follow_up_due
    from public.admission_leads l
    where l.institution_id = v_institution_id
      and l.deleted_at is null
      and (not v_counsellor_scoped or (l.assigned_to_user_id is not null and l.assigned_to_user_id = v_uid))
      and (p_lead_ids is null or l.id = any(p_lead_ids))
      and (p_sources is null or cardinality(p_sources) = 0 or l.source = any(p_sources))
      and (p_closing_source_id is null or l.closing_source_id = p_closing_source_id)
      and (p_programme_ids is null or cardinality(p_programme_ids) = 0 or l.programme_id = any(p_programme_ids))
      and (
        v_journey = 'ALL'
        or (v_journey = 'NOT_APPLIED' and l.converted_application_id is null)
        or (v_journey = 'HAS_APPLICATION' and l.converted_application_id is not null)
      )
      and (v_campaign is null or l.external_form_or_campaign ilike ('%' || v_campaign || '%'))
      and (p_created_from is null or l.created_at >= p_created_from)
      and (p_created_to is null or l.created_at <= p_created_to)
      and (p_activity_from is null or l.updated_at >= p_activity_from)
      and (p_activity_to is null or l.updated_at <= p_activity_to)
      and (
        (p_follow_up_from is null and p_follow_up_to is null)
        or (
          l.next_follow_up_at is not null
          and (p_follow_up_from is null or l.next_follow_up_at >= p_follow_up_from)
          and (p_follow_up_to is null or l.next_follow_up_at <= p_follow_up_to)
        )
      )
      and (
        v_search is null
        or l.lead_number ilike ('%' || v_search || '%')
        or l.first_name ilike ('%' || v_search || '%')
        or coalesce(l.middle_name, '') ilike ('%' || v_search || '%')
        or coalesce(l.last_name, '') ilike ('%' || v_search || '%')
        or coalesce(l.email, '') ilike ('%' || v_search || '%')
        or l.mobile ilike ('%' || v_search || '%')
      )
  )
  select jsonb_build_object(
    'ALL', count(*) filter (where matches_owner and matches_status and matches_follow_up_due)::int,
    'MY', count(*) filter (where assigned_to_user_id = v_uid and matches_status and matches_follow_up_due)::int,
    'UNASSIGNED', case
      when v_counsellor_scoped then 0
      else count(*) filter (
        where assigned_to_user_id is null
          and status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
          and matches_follow_up_due
      )::int
    end,
    'ASSIGNED', case
      when v_counsellor_scoped then 0
      else count(*) filter (
        where assigned_to_user_id is not null
          and matches_status
          and matches_follow_up_due
      )::int
    end,
    'QUALIFIED', count(*) filter (
      where matches_owner
        and status = 'QUALIFIED'
        and matches_follow_up_due
    )::int,
    'CONVERTED', count(*) filter (
      where matches_owner
        and status = 'CONVERTED'
        and matches_follow_up_due
    )::int,
    'NEEDS_FOLLOW_UP', count(*) filter (
      where matches_owner
        and matches_status
        and status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        and next_follow_up_at is not null
        and next_follow_up_at >= p_today_start
        and next_follow_up_at <= p_today_end
    )::int,
    'OVERDUE', count(*) filter (
      where matches_owner
        and matches_status
        and status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
        and next_follow_up_at is not null
        and next_follow_up_at < p_today_start
    )::int
  )
  into v_result
  from base;

  return coalesce(
    v_result,
    jsonb_build_object(
      'ALL', 0, 'MY', 0, 'UNASSIGNED', 0, 'ASSIGNED', 0,
      'NEEDS_FOLLOW_UP', 0, 'OVERDUE', 0, 'QUALIFIED', 0, 'CONVERTED', 0
    )
  );
end;
$$;

revoke all on function public.admissions_count_lead_queues_filtered(
  timestamptz, timestamptz, uuid[], uuid[], text[], text[], uuid, uuid[], text, text,
  timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text, text, boolean
) from public, anon;
grant execute on function public.admissions_count_lead_queues_filtered(
  timestamptz, timestamptz, uuid[], uuid[], text[], text[], uuid, uuid[], text, text,
  timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text, text, boolean
) to authenticated;

comment on function public.admissions_count_lead_queues_filtered(
  timestamptz, timestamptz, uuid[], uuid[], text[], text[], uuid, uuid[], text, text,
  timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text, text, boolean
) is 'Single-pass SECURITY INVOKER queue count aggregation for Lead Desk summary cards, matching active listLeads filters and RLS.';

-- ---------------------------------------------------------------------------
-- 2. Single-pass active workload counts per assignee (avoids fetching raw rows)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_staff_active_lead_counts(
  p_user_ids uuid[] default null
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
  v_result jsonb;
begin
  if v_uid is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.' using errcode = '42501';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    raise exception 'ADMISSIONS_FORBIDDEN: No active institution.' using errcode = '42501';
  end if;

  select coalesce(jsonb_object_agg(assigned_to_user_id::text, cnt), '{}'::jsonb)
  into v_result
  from (
    select l.assigned_to_user_id, count(*)::int as cnt
    from public.admission_leads l
    where l.institution_id = v_institution_id
      and l.deleted_at is null
      and l.assigned_to_user_id is not null
      and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
      and (p_user_ids is null or cardinality(p_user_ids) = 0 or l.assigned_to_user_id = any(p_user_ids))
    group by l.assigned_to_user_id
  ) grouped;

  return coalesce(v_result, '{}'::jsonb);
end;
$$;

revoke all on function public.admissions_staff_active_lead_counts(uuid[]) from public, anon;
grant execute on function public.admissions_staff_active_lead_counts(uuid[]) to authenticated;

comment on function public.admissions_staff_active_lead_counts(uuid[]) is
  'Single-pass SECURITY INVOKER active workload count per assignee for listAssignableLeadStaff().';

commit;
