-- ISSM OS — one-pass follow-up work-queue bucket counts.
-- Replaces four parallel PostgREST inner-join exact counts.
-- SECURITY INVOKER: follow-up and lead RLS remain in force.
-- TEAM requests require lead-ops manager permission.
-- Production apply requires explicit approval.

begin;

create or replace function public.admissions_count_followup_work_queue_buckets(
  p_scope text,
  p_counsellor_id uuid default null,
  p_programme_id uuid default null,
  p_now timestamptz default now(),
  p_today_start timestamptz default null,
  p_today_end timestamptz default null,
  p_lead_ids uuid[] default null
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
  v_scope text := upper(coalesce(nullif(btrim(p_scope), ''), 'MY'));
  v_today bigint := 0;
  v_overdue bigint := 0;
  v_upcoming bigint := 0;
  v_completed bigint := 0;
  v_today_start timestamptz;
  v_today_end timestamptz;
begin
  if v_uid is null then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.' using errcode = '42501';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    raise exception 'ADMISSIONS_FORBIDDEN: No active institution.' using errcode = '42501';
  end if;

  if v_scope not in ('MY', 'TEAM') then
    raise exception 'ADMISSIONS_VALIDATION: Scope must be MY or TEAM.' using errcode = '22023';
  end if;

  if v_scope = 'TEAM' and not public.is_admissions_lead_ops_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have permission to view team work.' using errcode = '42501';
  end if;

  if p_lead_ids is not null and cardinality(p_lead_ids) = 0 then
    return jsonb_build_object('TODAY', 0, 'OVERDUE', 0, 'UPCOMING', 0, 'COMPLETED', 0);
  end if;

  v_today_start := coalesce(
    p_today_start,
    date_trunc('day', timezone('utc', coalesce(p_now, now()))) at time zone 'utc'
  );
  v_today_end := coalesce(
    p_today_end,
    v_today_start + interval '1 day' - interval '1 millisecond'
  );

  select
    count(*) filter (
      where followup.status = 'OPEN'
        and followup.due_at is not null
        and followup.due_at >= v_today_start
        and followup.due_at <= v_today_end
    ),
    count(*) filter (
      where followup.status = 'OPEN'
        and followup.due_at is not null
        and followup.due_at < coalesce(p_now, now())
    ),
    count(*) filter (
      where followup.status = 'OPEN'
        and followup.due_at is not null
        and followup.due_at > v_today_end
    ),
    count(*) filter (where followup.status = 'COMPLETED')
  into v_today, v_overdue, v_upcoming, v_completed
  from public.admission_lead_followups followup
  join public.admission_leads lead_row
    on lead_row.id = followup.lead_id
   and lead_row.institution_id = followup.institution_id
  where followup.institution_id = v_institution_id
    and lead_row.deleted_at is null
    and (p_lead_ids is null or followup.lead_id = any (p_lead_ids))
    and (
      (v_scope = 'MY' and lead_row.assigned_to_user_id = v_uid)
      or (
        v_scope = 'TEAM'
        and (p_counsellor_id is null or lead_row.assigned_to_user_id = p_counsellor_id)
      )
    )
    and (p_programme_id is null or lead_row.programme_id = p_programme_id);

  return jsonb_build_object(
    'TODAY', coalesce(v_today, 0),
    'OVERDUE', coalesce(v_overdue, 0),
    'UPCOMING', coalesce(v_upcoming, 0),
    'COMPLETED', coalesce(v_completed, 0)
  );
end;
$$;

revoke all on function public.admissions_count_followup_work_queue_buckets(
  text, uuid, uuid, timestamptz, timestamptz, timestamptz, uuid[]
) from public, anon;
grant execute on function public.admissions_count_followup_work_queue_buckets(
  text, uuid, uuid, timestamptz, timestamptz, timestamptz, uuid[]
) to authenticated;

comment on function public.admissions_count_followup_work_queue_buckets(
  text, uuid, uuid, timestamptz, timestamptz, timestamptz, uuid[]
) is
  'SECURITY INVOKER follow-up work-queue buckets in one pass. MY stays assignment-scoped. TEAM requires lead-ops manager. RLS and REAL/TEST isolation stay on.';

commit;
