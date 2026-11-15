-- Website / public intake: least-privilege SECURITY DEFINER helpers for
-- counselor auto-assignment resolution and CRM timeline recording.
--
-- Background:
--   createServiceRoleClient() bypasses RLS but still needs privileges.
--   Direct service_role SELECT on admissions_staff_memberships would expose
--   cross-institution staff rows. Assignment settings and CRM event INSERT
--   are similarly locked to authenticated + RLS.
--   Existing admissions_intake_assign_lead_once already validates assignee
--   membership for the lead's institution before claiming the lead.
--
-- Scope (narrow / verified for Website → CRM completion) — EXPAND phase:
--   1) admissions_resolve_intake_assignee — institution-scoped settings +
--      eligible ACTIVE staff + ROUND_ROBIN / LOAD_BALANCED / PROGRAMME_BASED
--   2) admissions_record_intake_crm_event — insert whitelisted intake CRM
--      timeline types only when the lead belongs to p_institution_id
--   3) EXECUTE grants to service_role for those RPCs and for the existing
--      admissions_intake_assign_lead_once (re-assert revoke from PUBLIC/anon/
--      authenticated).
--   4) Preserve service_role EXECUTE on admissions_next_round_robin_assignee_intake
--      so current Production main (pre-#324) ROUND_ROBIN assignment keeps working
--      during the Vercel deploy window. Contract that privilege in a later
--      migration after #324 is live and rollback compatibility is verified.
--
-- Explicitly out of scope:
--   - GRANT SELECT on admissions_staff_memberships to service_role
--   - GRANT SELECT on admission_lead_assignment_settings to service_role
--   - GRANT INSERT on admission_lead_crm_events to service_role
--   - anon / authenticated privilege changes (other than EXECUTE revoke)
--   - Re-granting admission_integrations / secret tables (manual QA grants
--     already applied; migration ledger reconciliation is a separate task)
--   - Migration ledger repair
--   - Revoking service_role EXECUTE from round-robin-intake (contract migration)
--
-- Authorization note:
--   Callers MUST already have authorized the institution (path + API key /
--   provider verification) before invoking these RPCs via the service client.
--   Never expose SUPABASE_SECRET_KEY to the browser.
--
-- Transactional safety:
--   Entire file runs in one transaction. Each CREATE is followed immediately
--   by REVOKE from PUBLIC/anon/authenticated before GRANT to service_role so
--   there is no committed interim PUBLIC EXECUTE window.

begin;

-- ---------------------------------------------------------------------------
-- 1. Resolve assignee for intake (no broad staff-table grants)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_resolve_intake_assignee(
  p_institution_id uuid,
  p_programme_id uuid default null,
  p_offering_id uuid default null,
  p_preferred_assignee_id uuid default null
)
returns table (
  assignee_user_id uuid,
  mode text,
  from_preferred boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_mode text;
  v_fallback text;
  v_eligible uuid[];
  v_pick uuid;
  v_rule uuid;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;

  select coalesce(s.mode, 'MANUAL'), coalesce(s.fallback_mode, 'MANUAL')
    into v_mode, v_fallback
  from public.admission_lead_assignment_settings s
  where s.institution_id = p_institution_id;

  if v_mode is null then
    v_mode := 'MANUAL';
  end if;
  if v_fallback is null then
    v_fallback := 'MANUAL';
  end if;

  select coalesce(array_agg(x.user_id order by x.full_name, x.user_id::text), '{}'::uuid[])
    into v_eligible
  from (
    select distinct m.user_id, u.full_name
    from public.admissions_staff_memberships m
    join public.users u on u.id = m.user_id
    where m.institution_id = p_institution_id
      and m.status = 'ACTIVE'
      and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
      and u.status = 'ACTIVE'
  ) x;

  if p_preferred_assignee_id is not null
     and p_preferred_assignee_id = any (v_eligible) then
    assignee_user_id := p_preferred_assignee_id;
    mode := v_mode;
    from_preferred := true;
    return next;
    return;
  end if;

  if v_mode = 'MANUAL' or coalesce(array_length(v_eligible, 1), 0) = 0 then
    assignee_user_id := null;
    mode := v_mode;
    from_preferred := false;
    return next;
    return;
  end if;

  if v_mode = 'ROUND_ROBIN' then
    -- Nested SECURITY DEFINER call; eligible set built only from this institution.
    v_pick := public.admissions_next_round_robin_assignee_intake(p_institution_id, v_eligible);
    assignee_user_id := v_pick;
    mode := v_mode;
    from_preferred := false;
    return next;
    return;
  end if;

  if v_mode = 'LOAD_BALANCED' then
    select e.uid
      into v_pick
    from unnest(v_eligible) as e(uid)
    left join lateral (
      select count(*)::int as workload
      from public.admission_leads l
      where l.institution_id = p_institution_id
        and l.assigned_to_user_id = e.uid
        and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
    ) w on true
    order by coalesce(w.workload, 0) asc,
             (select u.full_name from public.users u where u.id = e.uid),
             e.uid::text
    limit 1;

    assignee_user_id := v_pick;
    mode := v_mode;
    from_preferred := false;
    return next;
    return;
  end if;

  -- PROGRAMME_BASED
  v_rule := null;
  if p_offering_id is not null then
    select r.assignee_user_id
      into v_rule
    from public.admission_lead_assignment_programme_rules r
    where r.institution_id = p_institution_id
      and r.admission_program_offering_id = p_offering_id
      and r.status = 'ACTIVE'
    limit 1;
  end if;
  if v_rule is null and p_programme_id is not null then
    select r.assignee_user_id
      into v_rule
    from public.admission_lead_assignment_programme_rules r
    where r.institution_id = p_institution_id
      and r.programme_id = p_programme_id
      and r.admission_program_offering_id is null
      and r.status = 'ACTIVE'
    limit 1;
  end if;

  if v_rule is not null and v_rule = any (v_eligible) then
    assignee_user_id := v_rule;
    mode := v_mode;
    from_preferred := false;
    return next;
    return;
  end if;

  if v_fallback = 'LOAD_BALANCED' and coalesce(array_length(v_eligible, 1), 0) > 0 then
    select e.uid
      into v_pick
    from unnest(v_eligible) as e(uid)
    left join lateral (
      select count(*)::int as workload
      from public.admission_leads l
      where l.institution_id = p_institution_id
        and l.assigned_to_user_id = e.uid
        and l.status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
    ) w on true
    order by coalesce(w.workload, 0) asc,
             (select u.full_name from public.users u where u.id = e.uid),
             e.uid::text
    limit 1;
    assignee_user_id := v_pick;
    mode := v_mode;
    from_preferred := false;
    return next;
    return;
  end if;

  assignee_user_id := null;
  mode := v_mode;
  from_preferred := false;
  return next;
end;
$$;

-- Close default PUBLIC EXECUTE before any grant (same transaction).
revoke all on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)
  to service_role;

comment on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid) is
  'Intake-only assignee resolution. Institution-scoped; never returns other-tenant staff. service_role EXECUTE only.';

-- ---------------------------------------------------------------------------
-- 2. Record intake CRM timeline event (lead must belong to institution)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_record_intake_crm_event(
  p_institution_id uuid,
  p_lead_id uuid,
  p_event_type text,
  p_remarks text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_institution_id is null or p_lead_id is null then
    return false;
  end if;

  if p_event_type not in (
    'LEAD_CREATED_FROM_INTEGRATION',
    'LEAD_IMPORTED',
    'INTEGRATION_DUPLICATE',
    'LEAD_ASSIGNED'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: unsupported intake CRM event type';
  end if;

  if not exists (
    select 1
    from public.admission_leads l
    where l.id = p_lead_id
      and l.institution_id = p_institution_id
  ) then
    return false;
  end if;

  insert into public.admission_lead_crm_events (
    institution_id,
    lead_id,
    event_type,
    remarks,
    performed_at
  ) values (
    p_institution_id,
    p_lead_id,
    p_event_type,
    left(coalesce(p_remarks, ''), 500),
    now()
  );

  return true;
end;
$$;

revoke all on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)
  to service_role;

comment on function public.admissions_record_intake_crm_event(uuid, uuid, text, text) is
  'Intake CRM timeline writer. Verifies lead belongs to institution; whitelisted event types only. service_role EXECUTE only.';

-- ---------------------------------------------------------------------------
-- 3. Existing assign-once / round-robin: re-assert PUBLIC lockdown; keep
--    service_role EXECUTE on both RPCs the current Production app still calls.
-- ---------------------------------------------------------------------------
revoke all on function public.admissions_intake_assign_lead_once(uuid, uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.admissions_intake_assign_lead_once(
  uuid, uuid, uuid, text, text, text
) to service_role;

-- Expand: lock browser/JWT roles off round-robin, but KEEP service_role EXECUTE
-- so pre-#324 Production main ROUND_ROBIN intake does not break mid-deploy.
-- Contract migration later revokes service_role after #324 is verified live.
revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])
  to service_role;

commit;
