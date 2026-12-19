-- ISSM College OS
-- Additive migration: Lead Desk pagination indexes & server-side Reassignment History RPCs.
--
-- Scope:
--   1. Deterministic composite partial indexes on public.admission_leads for fast
--      institution-wide and counsellor-scoped pagination (created_at DESC, id DESC)
--      at thousands/lakhs of rows without deep-offset table scans.
--   2. Composite indexes on public.admission_lead_assignment_events for server-side
--      filtering by previous assignee, new assignee, actor, and timestamp.
--   3. Read-only, fail-closed SECURITY DEFINER RPCs for:
--      - public.admissions_list_assignment_history (server-side filtered + paginated history)
--      - public.admissions_list_lead_assignment_events (chronological chain for a visible lead)
--      - public.admissions_assignment_history_filter_options (actual DB filter values)
--
-- Security & Isolation:
--   - Does NOT weaken RLS or modify existing policies/tables/data.
--   - Every RPC strictly verifies current_app_user_institution_id(), is_admissions_leads_reader(),
--     and fail-closed counsellor portfolio isolation (l.assigned_to_user_id = auth.uid() when
--     not a lead-ops manager or when holding an active COUNSELLOR membership).
--   - Revokes PUBLIC / anon EXECUTE inside the same transaction; grants EXECUTE to authenticated only.
--   - Resolves staff names (previous_owner_name, new_owner_name, performed_by_name) safely for
--     same-institution leads visible to the caller without widening public.users SELECT RLS.
--   - Preserves REAL/TEST and institution isolation (institution_id = current_app_user_institution_id()).

begin;

-- ---------------------------------------------------------------------------
-- 1. Pagination & Reassignment History Indexes (additive, idempotent)
-- ---------------------------------------------------------------------------
create index if not exists admission_leads_inst_active_created_id_idx
  on public.admission_leads (institution_id, created_at desc, id desc)
  where deleted_at is null;

create index if not exists admission_leads_inst_assignee_active_created_id_idx
  on public.admission_leads (institution_id, assigned_to_user_id, created_at desc, id desc)
  where deleted_at is null and assigned_to_user_id is not null;

create index if not exists admission_lead_assignment_events_inst_performed_idx
  on public.admission_lead_assignment_events (institution_id, performed_at desc, id desc);

create index if not exists admission_lead_assignment_events_inst_prev_owner_idx
  on public.admission_lead_assignment_events (institution_id, previous_owner_user_id, performed_at desc)
  where previous_owner_user_id is not null;

create index if not exists admission_lead_assignment_events_inst_new_owner_idx
  on public.admission_lead_assignment_events (institution_id, new_owner_user_id, performed_at desc)
  where new_owner_user_id is not null;

create index if not exists admission_lead_assignment_events_inst_actor_idx
  on public.admission_lead_assignment_events (institution_id, performed_by, performed_at desc)
  where performed_by is not null;

-- ---------------------------------------------------------------------------
-- 2. Server-side filtered & paginated Reassignment History RPC
-- ---------------------------------------------------------------------------
create or replace function public.admissions_list_assignment_history(
  p_page integer default 1,
  p_page_size integer default 25,
  p_reassignment_status text default 'ALL',
  p_previous_owner_user_id uuid default null,
  p_new_owner_user_id uuid default null,
  p_performed_by uuid default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_source text default null,
  p_programme_id uuid default null,
  p_search text default null
)
returns table (
  id uuid,
  institution_id uuid,
  lead_id uuid,
  event_type text,
  previous_owner_user_id uuid,
  new_owner_user_id uuid,
  assignment_mode text,
  reason text,
  import_batch_id uuid,
  operation_batch_id uuid,
  admin_remarks text,
  expected_previous_owner_user_id uuid,
  performed_by uuid,
  performed_at timestamptz,
  performed_by_name text,
  previous_owner_name text,
  new_owner_name text,
  lead_number text,
  lead_name text,
  lead_source text,
  lead_programme_id uuid,
  lead_programme_code text,
  lead_programme_name text,
  lead_current_owner_user_id uuid,
  lead_current_owner_name text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_institution_id uuid;
  v_user_id uuid;
  v_is_lead_ops boolean;
  v_has_counsellor_membership boolean;
  v_can_view_all boolean;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 25), 1), 100);
  v_offset integer;
  v_status text := upper(coalesce(nullif(btrim(p_reassignment_status), ''), 'ALL'));
  v_source text := upper(nullif(btrim(p_source), ''));
  v_search text := nullif(btrim(p_search), '');
begin
  v_user_id := auth.uid();
  v_institution_id := public.current_app_user_institution_id();

  if v_user_id is null or v_institution_id is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.';
  end if;

  -- Belt-and-suspenders: active COUNSELLOR membership always forces portfolio scope.
  select exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = v_user_id
      and m.institution_id = v_institution_id
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) into v_has_counsellor_membership;

  v_is_lead_ops := public.is_admissions_lead_ops_manager();
  v_can_view_all := v_is_lead_ops and not v_has_counsellor_membership;
  v_offset := (v_page - 1) * v_page_size;

  return query
  with filtered as (
    select
      e.id,
      e.institution_id,
      e.lead_id,
      e.event_type,
      e.previous_owner_user_id,
      e.new_owner_user_id,
      e.assignment_mode,
      e.reason,
      e.import_batch_id,
      e.operation_batch_id,
      e.admin_remarks,
      e.expected_previous_owner_user_id,
      e.performed_by,
      e.performed_at,
      perf.full_name as performed_by_name,
      prev_u.full_name as previous_owner_name,
      new_u.full_name as new_owner_name,
      l.lead_number,
      btrim(concat_ws(' ', l.first_name, nullif(l.middle_name, ''), l.last_name)) as lead_name,
      l.source as lead_source,
      coalesce(l.programme_id, o.programme_id) as lead_programme_id,
      prog.code as lead_programme_code,
      prog.name as lead_programme_name,
      l.assigned_to_user_id as lead_current_owner_user_id,
      curr_u.full_name as lead_current_owner_name
    from public.admission_lead_assignment_events e
    join public.admission_leads l
      on l.id = e.lead_id
     and l.institution_id = e.institution_id
    left join public.admission_program_offerings o
      on o.id = l.admission_program_offering_id
     and o.institution_id = l.institution_id
    left join public.programmes prog
      on prog.id = coalesce(l.programme_id, o.programme_id)
     and prog.institution_id = l.institution_id
    left join public.users perf
      on perf.id = e.performed_by
     and perf.institution_id = e.institution_id
    left join public.users prev_u
      on prev_u.id = e.previous_owner_user_id
     and prev_u.institution_id = e.institution_id
    left join public.users new_u
      on new_u.id = e.new_owner_user_id
     and new_u.institution_id = e.institution_id
    left join public.users curr_u
      on curr_u.id = l.assigned_to_user_id
     and curr_u.institution_id = l.institution_id
    where e.institution_id = v_institution_id
      and l.deleted_at is null
      and e.event_type in ('LEAD_ASSIGNED', 'LEAD_REASSIGNED', 'ASSIGNMENT_ENGINE_APPLIED')
      and (
        v_can_view_all
        or (
          l.assigned_to_user_id is not null
          and l.assigned_to_user_id = v_user_id
        )
      )
      and (
        v_status = 'ALL'
        or (v_status = 'REASSIGNED' and (e.event_type = 'LEAD_REASSIGNED' or e.previous_owner_user_id is not null))
        or (v_status = 'INITIAL_ASSIGNED' and e.event_type in ('LEAD_ASSIGNED', 'ASSIGNMENT_ENGINE_APPLIED') and e.previous_owner_user_id is null and e.new_owner_user_id is not null)
        or (v_status = 'UNASSIGNED' and e.new_owner_user_id is null)
      )
      and (p_previous_owner_user_id is null or e.previous_owner_user_id = p_previous_owner_user_id)
      and (
        p_new_owner_user_id is null
        or e.new_owner_user_id = p_new_owner_user_id
        or l.assigned_to_user_id = p_new_owner_user_id
      )
      and (p_performed_by is null or e.performed_by = p_performed_by)
      and (p_date_from is null or e.performed_at >= p_date_from)
      and (p_date_to is null or e.performed_at <= p_date_to)
      and (v_source is null or v_source = 'ALL' or upper(l.source) = v_source)
      and (p_programme_id is null or coalesce(l.programme_id, o.programme_id) = p_programme_id)
      and (
        v_search is null
        or l.lead_number ilike ('%' || v_search || '%')
        or l.first_name ilike ('%' || v_search || '%')
        or coalesce(l.last_name, '') ilike ('%' || v_search || '%')
        or l.mobile ilike ('%' || v_search || '%')
        or coalesce(e.reason, '') ilike ('%' || v_search || '%')
        or coalesce(e.admin_remarks, '') ilike ('%' || v_search || '%')
      )
  ),
  counted as (
    select
      f.*,
      count(*) over () as total_count
    from filtered f
  )
  select
    c.id,
    c.institution_id,
    c.lead_id,
    c.event_type,
    c.previous_owner_user_id,
    c.new_owner_user_id,
    c.assignment_mode,
    c.reason,
    c.import_batch_id,
    c.operation_batch_id,
    c.admin_remarks,
    c.expected_previous_owner_user_id,
    c.performed_by,
    c.performed_at,
    c.performed_by_name,
    c.previous_owner_name,
    c.new_owner_name,
    c.lead_number,
    c.lead_name,
    c.lead_source,
    c.lead_programme_id,
    c.lead_programme_code,
    c.lead_programme_name,
    c.lead_current_owner_user_id,
    c.lead_current_owner_name,
    c.total_count
  from counted c
  order by c.performed_at desc, c.id desc
  limit v_page_size
  offset v_offset;
end;
$$;

revoke all on function public.admissions_list_assignment_history(
  integer, integer, text, uuid, uuid, uuid, timestamptz, timestamptz, text, uuid, text
) from public, anon;
grant execute on function public.admissions_list_assignment_history(
  integer, integer, text, uuid, uuid, uuid, timestamptz, timestamptz, text, uuid, text
) to authenticated;

comment on function public.admissions_list_assignment_history(
  integer, integer, text, uuid, uuid, uuid, timestamptz, timestamptz, text, uuid, text
) is 'Server-side filtered and paginated lead assignment/reassignment history with strict institution and counsellor isolation.';

-- ---------------------------------------------------------------------------
-- 3. Single-lead chronological assignment/reassignment events RPC
-- ---------------------------------------------------------------------------
create or replace function public.admissions_list_lead_assignment_events(
  p_lead_id uuid
)
returns table (
  id uuid,
  institution_id uuid,
  lead_id uuid,
  event_type text,
  previous_owner_user_id uuid,
  new_owner_user_id uuid,
  assignment_mode text,
  reason text,
  import_batch_id uuid,
  operation_batch_id uuid,
  admin_remarks text,
  expected_previous_owner_user_id uuid,
  performed_by uuid,
  performed_at timestamptz,
  performed_by_name text,
  previous_owner_name text,
  new_owner_name text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_institution_id uuid;
  v_user_id uuid;
  v_has_counsellor_membership boolean;
  v_can_view_all boolean;
  v_lead_owner uuid;
begin
  v_user_id := auth.uid();
  v_institution_id := public.current_app_user_institution_id();

  if v_user_id is null or v_institution_id is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.';
  end if;

  if p_lead_id is null then
    return;
  end if;

  select exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = v_user_id
      and m.institution_id = v_institution_id
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) into v_has_counsellor_membership;

  v_can_view_all := public.is_admissions_lead_ops_manager() and not v_has_counsellor_membership;

  select l.assigned_to_user_id
    into v_lead_owner
  from public.admission_leads l
  where l.id = p_lead_id
    and l.institution_id = v_institution_id
    and l.deleted_at is null;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: Lead was not found.';
  end if;

  if not v_can_view_all and (v_lead_owner is null or v_lead_owner <> v_user_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: Lead was not found.';
  end if;

  return query
  select
    e.id,
    e.institution_id,
    e.lead_id,
    e.event_type,
    e.previous_owner_user_id,
    e.new_owner_user_id,
    e.assignment_mode,
    e.reason,
    e.import_batch_id,
    e.operation_batch_id,
    e.admin_remarks,
    e.expected_previous_owner_user_id,
    e.performed_by,
    e.performed_at,
    perf.full_name as performed_by_name,
    prev_u.full_name as previous_owner_name,
    new_u.full_name as new_owner_name
  from public.admission_lead_assignment_events e
  left join public.users perf
    on perf.id = e.performed_by
   and perf.institution_id = e.institution_id
  left join public.users prev_u
    on prev_u.id = e.previous_owner_user_id
   and prev_u.institution_id = e.institution_id
  left join public.users new_u
    on new_u.id = e.new_owner_user_id
   and new_u.institution_id = e.institution_id
  where e.institution_id = v_institution_id
    and e.lead_id = p_lead_id
  order by e.performed_at desc, e.id desc;
end;
$$;

revoke all on function public.admissions_list_lead_assignment_events(uuid) from public, anon;
grant execute on function public.admissions_list_lead_assignment_events(uuid) to authenticated;

comment on function public.admissions_list_lead_assignment_events(uuid) is
  'Returns assignment and reassignment events for a single visible lead with resolved same-institution staff names.';

-- ---------------------------------------------------------------------------
-- 4. Dynamic filter options for Reassignment History (actual DB values only)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_assignment_history_filter_options()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_institution_id uuid;
  v_user_id uuid;
  v_has_counsellor_membership boolean;
  v_can_view_all boolean;
  v_result jsonb;
begin
  v_user_id := auth.uid();
  v_institution_id := public.current_app_user_institution_id();

  if v_user_id is null or v_institution_id is null or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: You do not have access.';
  end if;

  select exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = v_user_id
      and m.institution_id = v_institution_id
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) into v_has_counsellor_membership;

  v_can_view_all := public.is_admissions_lead_ops_manager() and not v_has_counsellor_membership;

  with visible_events as (
    select
      e.previous_owner_user_id,
      e.new_owner_user_id,
      e.performed_by,
      l.source as lead_source,
      coalesce(l.programme_id, o.programme_id) as lead_programme_id,
      l.assigned_to_user_id as lead_current_owner_user_id
    from public.admission_lead_assignment_events e
    join public.admission_leads l
      on l.id = e.lead_id
     and l.institution_id = e.institution_id
    left join public.admission_program_offerings o
      on o.id = l.admission_program_offering_id
     and o.institution_id = l.institution_id
    where e.institution_id = v_institution_id
      and l.deleted_at is null
      and e.event_type in ('LEAD_ASSIGNED', 'LEAD_REASSIGNED', 'ASSIGNMENT_ENGINE_APPLIED')
      and (
        v_can_view_all
        or (
          l.assigned_to_user_id is not null
          and l.assigned_to_user_id = v_user_id
        )
      )
  ),
  prev_assignees as (
    select distinct u.id, u.full_name
    from visible_events v
    join public.users u
      on u.id = v.previous_owner_user_id
     and u.institution_id = v_institution_id
    order by u.full_name
  ),
  new_assignees as (
    select distinct u.id, u.full_name
    from (
      select new_owner_user_id as uid from visible_events where new_owner_user_id is not null
      union
      select lead_current_owner_user_id as uid from visible_events where lead_current_owner_user_id is not null
    ) s
    join public.users u
      on u.id = s.uid
     and u.institution_id = v_institution_id
    order by u.full_name
  ),
  actors as (
    select distinct u.id, u.full_name
    from visible_events v
    join public.users u
      on u.id = v.performed_by
     and u.institution_id = v_institution_id
    order by u.full_name
  ),
  sources as (
    select distinct
      v.lead_source as code,
      coalesce(src.name, initcap(replace(lower(v.lead_source), '_', ' '))) as name
    from visible_events v
    left join public.admission_lead_sources src
      on src.institution_id = v_institution_id
     and upper(src.code) = upper(v.lead_source)
    where v.lead_source is not null and btrim(v.lead_source) <> ''
    order by name
  ),
  programmes as (
    select distinct p.id, p.code, p.name
    from visible_events v
    join public.programmes p
      on p.id = v.lead_programme_id
     and p.institution_id = v_institution_id
    order by p.code, p.name
  )
  select jsonb_build_object(
    'previousAssignees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name)) from prev_assignees), '[]'::jsonb),
    'newAssignees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name)) from new_assignees), '[]'::jsonb),
    'reassignedBy', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name)) from actors), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name)) from sources), '[]'::jsonb),
    'programmes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name)) from programmes), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admissions_assignment_history_filter_options() from public, anon;
grant execute on function public.admissions_assignment_history_filter_options() to authenticated;

comment on function public.admissions_assignment_history_filter_options() is
  'Returns distinct actual DB filter values (previous/new assignees, actors, sources, programmes) from authorized assignment history rows.';

commit;
