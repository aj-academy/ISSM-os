-- P0: CRM Activity Persistence, Atomic Transactions, Idempotency, RLS InitPlan,
-- Covering Composite Indexes, and Single-Trip Snapshot RPC.
-- Preserves all ISSM-OS RBAC, Counsellor Portfolio Isolation, Institution Isolation,
-- and REAL/TEST Operational Scope Guard semantics.

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. Idempotency columns & unique partial indexes (prevent double-submit / retry duplicates)
-- ---------------------------------------------------------------------------
alter table public.admission_lead_calls
  add column if not exists client_request_id text;

alter table public.admission_lead_followups
  add column if not exists client_request_id text;

alter table public.admission_crm_tasks
  add column if not exists client_request_id text;

alter table public.admission_lead_crm_events
  add column if not exists client_request_id text;

create unique index if not exists admission_lead_calls_inst_client_req_uidx
  on public.admission_lead_calls (institution_id, client_request_id)
  where client_request_id is not null;

create unique index if not exists admission_lead_followups_inst_client_req_uidx
  on public.admission_lead_followups (institution_id, client_request_id)
  where client_request_id is not null;

create unique index if not exists admission_crm_tasks_inst_client_req_uidx
  on public.admission_crm_tasks (institution_id, client_request_id)
  where client_request_id is not null;

create unique index if not exists admission_lead_crm_events_inst_client_req_uidx
  on public.admission_lead_crm_events (institution_id, client_request_id, event_type)
  where client_request_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Covering composite indexes for 50-lakh lead CRM timeline & activity reads
-- ---------------------------------------------------------------------------
create index if not exists admission_lead_crm_events_inst_lead_perf_idx
  on public.admission_lead_crm_events (institution_id, lead_id, performed_at desc);

create index if not exists admission_lead_calls_inst_lead_called_idx
  on public.admission_lead_calls (institution_id, lead_id, called_at desc);

create index if not exists admission_lead_followups_inst_lead_occurred_idx
  on public.admission_lead_followups (institution_id, lead_id, occurred_at desc);

create index if not exists admission_lead_followups_inst_lead_status_due_idx
  on public.admission_lead_followups (institution_id, lead_id, status, due_at);

create index if not exists admission_crm_tasks_inst_lead_due_idx
  on public.admission_crm_tasks (institution_id, lead_id, due_at)
  where lead_id is not null;

create index if not exists admission_lead_assignment_events_inst_lead_perf_idx
  on public.admission_lead_assignment_events (institution_id, lead_id, performed_at desc);

create index if not exists admission_communication_jobs_inst_lead_created_idx
  on public.admission_communication_jobs (institution_id, lead_id, created_at desc)
  where lead_id is not null;

-- ---------------------------------------------------------------------------
-- 3. RLS Helper InitPlan Optimization (wrap auth.uid() & stable lookups in (select ...))
-- ---------------------------------------------------------------------------
create or replace function public.current_app_user_institution_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select institution_id
  from public.users
  where id = (select auth.uid());
$$;

create or replace function public.current_app_user_is_active()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.users
    where id = (select auth.uid())
      and status = 'ACTIVE'
  );
$$;

create or replace function public.current_app_user_data_class()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(u.data_class, 'UNKNOWN')
  from public.users u
  where u.id = (select auth.uid());
$$;

create or replace function public.current_user_has_module(p_module text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    (select public.is_global_super_admin())
    or exists (
      select 1
      from public.user_module_access a
      join public.users u on u.id = a.user_id
      where a.user_id = (select auth.uid())
        and a.module = p_module
        and a.status = 'ACTIVE'
        and u.status = 'ACTIVE'
    );
$$;

create or replace function public.is_admissions_active_staff()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
    and (select public.current_user_has_module('ADMISSIONS'))
    and (
      (select public.is_admissions_module_admin())
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = (select auth.uid())
          and m.institution_id = (select public.current_app_user_institution_id())
          and m.status = 'ACTIVE'
      )
    );
$$;

create or replace function public.is_admissions_lead_ops_manager()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
    and (select public.current_user_has_module('ADMISSIONS'))
    and (
      (select public.is_admissions_module_admin())
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = (select auth.uid())
          and m.institution_id = (select public.current_app_user_institution_id())
          and m.status = 'ACTIVE'
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
      )
    );
$$;

create or replace function public.is_admissions_leads_writer()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
    and (select public.current_user_has_module('ADMISSIONS'))
    and (
      (select public.is_admissions_module_admin())
      or exists (
        select 1
        from public.admissions_staff_memberships m
        where m.user_id = (select auth.uid())
          and m.institution_id = (select public.current_app_user_institution_id())
          and m.status = 'ACTIVE'
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
      )
    );
$$;

create or replace function public.actor_belongs_to_scope(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select target_scope is not null
     and exists (
       select 1
       from public.data_scope_memberships membership
       where membership.scope_id = target_scope
         and membership.user_id = (select auth.uid())
     );
$$;

create or replace function public.operational_scope_visible(target_scope uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
     and case
       when target_scope is null then
         coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST'
       else exists (
         select 1
         from public.data_scopes s
         where s.id = target_scope
           and s.institution_id = (select public.current_app_user_institution_id())
           and (
             (
               s.kind = 'TEST'
               and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') = 'TEST'
               and public.actor_belongs_to_scope(target_scope)
             )
             or (
               s.kind = 'REAL'
               and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST'
               and (
                 public.actor_belongs_to_scope(target_scope)
                 or coalesce((select public.current_app_user_data_class()), 'UNKNOWN') = 'UNKNOWN'
               )
             )
           )
       )
     end;
$$;

create or replace function public.admissions_lead_id_visible(p_lead_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.admission_leads l
    where l.id = p_lead_id
      and l.institution_id = (select public.current_app_user_institution_id())
      and l.deleted_at is null
      and public.admissions_lead_row_visible(l.assigned_to_user_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. Skip redundant FK lookups on admission_leads UPDATE when columns unchanged
-- ---------------------------------------------------------------------------
create or replace function public.admission_leads_assert_integrity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_membership public.admissions_staff_memberships%rowtype;
  v_programme public.programmes%rowtype;
  v_offering public.admission_program_offerings%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.lead_number is distinct from old.lead_number then
      raise exception 'ADMISSIONS_VALIDATION: lead number is immutable';
    end if;
    if new.institution_id is distinct from old.institution_id then
      raise exception 'ADMISSIONS_VALIDATION: institution cannot be changed on a lead';
    end if;
    if old.status = 'CONVERTED' and new.status is distinct from 'CONVERTED' then
      raise exception 'ADMISSIONS_VALIDATION: converted leads cannot change status';
    end if;
    if old.status = 'CONVERTED'
       and (
         new.converted_applicant_id is distinct from old.converted_applicant_id
         or new.converted_application_id is distinct from old.converted_application_id
       ) then
      raise exception 'ADMISSIONS_VALIDATION: conversion references are immutable';
    end if;
  end if;

  if new.programme_id is not null
     and (tg_op = 'INSERT' or new.programme_id is distinct from old.programme_id) then
    select * into v_programme
    from public.programmes
    where id = new.programme_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: programme was not found';
    end if;
    if v_programme.institution_id is distinct from new.institution_id then
      raise exception 'ADMISSIONS_VALIDATION: programme must belong to the same institution';
    end if;
  end if;

  if new.admission_program_offering_id is not null
     and (tg_op = 'INSERT' or new.admission_program_offering_id is distinct from old.admission_program_offering_id or new.programme_id is distinct from old.programme_id) then
    select * into v_offering
    from public.admission_program_offerings
    where id = new.admission_program_offering_id
      and institution_id = new.institution_id;
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: programme offering was not found in this institution';
    end if;
    if new.programme_id is null then
      new.programme_id := v_offering.programme_id;
    elsif new.programme_id is distinct from v_offering.programme_id then
      raise exception 'ADMISSIONS_VALIDATION: programme interest must match the selected offering';
    end if;
  end if;

  if new.assigned_to_user_id is not null
     and (tg_op = 'INSERT' or new.assigned_to_user_id is distinct from old.assigned_to_user_id) then
    select * into v_membership
    from public.admissions_staff_memberships
    where user_id = new.assigned_to_user_id
      and institution_id = new.institution_id
      and status = 'ACTIVE'
      and role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR');
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: assigned staff must be an active Admissions counsellor/admin in this institution';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RLS Policy InitPlan Upgrades on CRM tables (preserving exact semantics)
-- ---------------------------------------------------------------------------
alter policy admission_leads_insert_writer
  on public.admission_leads
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
  );

alter policy admission_leads_update_writer
  on public.admission_leads
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and public.admissions_lead_row_visible(assigned_to_user_id)
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or assigned_to_user_id = (select auth.uid())
    )
  );

alter policy admission_lead_calls_select
  on public.admission_lead_calls
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_calls_insert
  on public.admission_lead_calls
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and staff_user_id = (select auth.uid())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_crm_events_select
  on public.admission_lead_crm_events
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_crm_events_insert
  on public.admission_lead_crm_events
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_followups_select_reader
  on public.admission_lead_followups
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_followups_insert_writer
  on public.admission_lead_followups
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_lead_followups_update_writer
  on public.admission_lead_followups
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and public.admissions_lead_id_visible(lead_id)
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and public.admissions_lead_id_visible(lead_id)
  );

alter policy admission_crm_tasks_select
  on public.admission_crm_tasks
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_reader())
    and (
      (select public.is_admissions_lead_ops_manager())
      or assigned_to_user_id = (select auth.uid())
      or created_by = (select auth.uid())
    )
  );

alter policy admission_crm_tasks_insert
  on public.admission_crm_tasks
  to authenticated
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or assigned_to_user_id = (select auth.uid())
    )
  );

alter policy admission_crm_tasks_update
  on public.admission_crm_tasks
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or assigned_to_user_id = (select auth.uid())
    )
  )
  with check (
    institution_id = (select public.current_app_user_institution_id())
    and (select public.is_admissions_leads_writer())
    and (
      (select public.is_admissions_lead_ops_manager())
      or assigned_to_user_id = (select auth.uid())
    )
  );

alter policy admission_lead_assignment_events_select
  on public.admission_lead_assignment_events
  to authenticated
  using (
    institution_id = (select public.current_app_user_institution_id())
    and (
      (select public.is_admissions_lead_ops_manager())
      or public.admissions_lead_id_visible(lead_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Internal scope + lead assertion helper for atomic CRM RPCs
-- ---------------------------------------------------------------------------
create or replace function public._admissions_crm_resolve_actor_scope()
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_class text;
  v_default_scope uuid;
begin
  if v_uid is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required' using errcode = '42501';
  end if;
  if not public.current_app_user_is_active() or not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access' using errcode = '42501';
  end if;
  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');
  v_default_scope := public.current_app_user_default_scope_id();
  if v_actor_class = 'TEST'
     and (v_default_scope is null or not public.operational_scope_visible(v_default_scope)) then
    raise exception 'ADMISSIONS_FORBIDDEN: TEST actors must write within their own private TEST scope'
      using errcode = '42501';
  end if;
  return v_default_scope;
end;
$$;

revoke all on function public._admissions_crm_resolve_actor_scope() from public, anon, authenticated;

create or replace function public._admissions_crm_lock_visible_lead(p_lead_id uuid)
returns public.admission_leads
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
begin
  if v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: institution context missing' using errcode = '42501';
  end if;
  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_inst
    and deleted_at is null
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;
  if not public.admissions_lead_row_visible(v_lead.assigned_to_user_id)
     or not public.operational_scope_visible(v_lead.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;
  return v_lead;
end;
$$;

revoke all on function public._admissions_crm_lock_visible_lead(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Atomic CRM Mutation RPCs (1 round-trip, transactional, idempotent)
-- ---------------------------------------------------------------------------

-- 7a. Atomic logCall (+ auto NEW->CONTACTED + CRM events + optional scheduled followup + audit)
create or replace function public.admissions_crm_log_call(
  p_lead_id uuid,
  p_outcome text,
  p_called_at timestamptz default null,
  p_duration_seconds integer default null,
  p_remarks text default null,
  p_create_followup boolean default false,
  p_followup_due_at timestamptz default null,
  p_followup_summary text default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_lead public.admission_leads%rowtype;
  v_call public.admission_lead_calls%rowtype;
  v_followup public.admission_lead_followups%rowtype;
  v_ev_call public.admission_lead_crm_events%rowtype;
  v_ev_status public.admission_lead_crm_events%rowtype;
  v_ev_fu public.admission_lead_crm_events%rowtype;
  v_events jsonb := '[]'::jsonb;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_called_at timestamptz := coalesce(p_called_at, now());
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
  v_need_followup boolean := coalesce(p_create_followup, false) or p_outcome = 'CALLBACK_REQUESTED';
  v_next_status text;
  v_next_fu_at timestamptz;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if p_outcome not in ('ATTEMPTED', 'CONNECTED', 'NO_ANSWER', 'BUSY', 'CALLBACK_REQUESTED') then
    raise exception 'ADMISSIONS_VALIDATION: invalid call outcome';
  end if;
  if p_duration_seconds is not null and (p_duration_seconds < 0 or p_duration_seconds > 86400) then
    raise exception 'ADMISSIONS_VALIDATION: invalid call duration';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  -- Idempotency check
  if v_req_id is not null then
    select * into v_call
    from public.admission_lead_calls
    where institution_id = v_inst
      and client_request_id = v_req_id
    limit 1;
    if found then
      if v_call.lead_id is distinct from p_lead_id then
        raise exception 'ADMISSIONS_CONFLICT: duplicate client request id for another lead';
      end if;
      select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('performed_by_name', v_actor_name) order by e.performed_at desc), '[]'::jsonb)
      into v_events
      from public.admission_lead_crm_events e
      where e.institution_id = v_inst and e.client_request_id = v_req_id;

      select * into v_followup
      from public.admission_lead_followups
      where institution_id = v_inst and client_request_id = v_req_id || ':followup'
      limit 1;

      return jsonb_build_object(
        'call', to_jsonb(v_call),
        'staff_name', v_actor_name,
        'lead_status', v_lead.status,
        'next_follow_up_at', v_lead.next_follow_up_at,
        'created_followup', case when v_followup.id is not null then to_jsonb(v_followup) else null end,
        'crm_events', v_events,
        'idempotent_replay', true
      );
    end if;
  end if;

  if v_need_followup and p_followup_due_at is null then
    raise exception 'ADMISSIONS_VALIDATION: Follow-up due date/time is required for this call outcome.';
  end if;
  if v_need_followup and v_lead.status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    raise exception 'ADMISSIONS_VALIDATION: Follow-ups cannot be scheduled on terminal leads.';
  end if;

  insert into public.admission_lead_calls (
    institution_id, lead_id, staff_user_id, called_at, outcome,
    duration_seconds, remarks, created_by, scope_id, client_request_id
  ) values (
    v_inst, p_lead_id, v_uid, v_called_at, p_outcome,
    p_duration_seconds, v_remarks, v_uid, v_scope, v_req_id
  )
  returning * into v_call;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, call_id, to_value, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, 'CALL_LOGGED', v_call.id, p_outcome, v_remarks, v_uid, v_req_id
  )
  returning * into v_ev_call;
  v_events := v_events || jsonb_build_array(to_jsonb(v_ev_call) || jsonb_build_object('performed_by_name', v_actor_name));

  v_next_status := v_lead.status;
  v_next_fu_at := v_lead.next_follow_up_at;

  if p_outcome = 'CONNECTED' and v_lead.status = 'NEW' then
    update public.admission_leads
    set status = 'CONTACTED', updated_by = v_uid, updated_at = now()
    where id = p_lead_id and institution_id = v_inst;
    v_next_status := 'CONTACTED';

    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, from_value, to_value, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'STATUS_CHANGED', 'NEW', 'CONTACTED',
      'Auto-advanced after connected call.', v_uid, v_req_id
    )
    returning * into v_ev_status;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev_status) || jsonb_build_object('performed_by_name', v_actor_name));
  end if;

  if v_need_followup and p_followup_due_at is not null then
    insert into public.admission_lead_followups (
      institution_id, lead_id, follow_up_type, summary, status, due_at,
      created_by, updated_by, scope_id, client_request_id
    ) values (
      v_inst, p_lead_id, 'CALL',
      coalesce(nullif(btrim(coalesce(p_followup_summary, '')), ''), 'Callback for lead ' || p_lead_id::text),
      'OPEN', p_followup_due_at, v_uid, v_uid, v_scope,
      case when v_req_id is not null then v_req_id || ':followup' else null end
    )
    returning * into v_followup;

    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, followup_id, to_value, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'FOLLOW_UP_CREATED', v_followup.id,
      to_char(p_followup_due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      v_followup.summary, v_uid, v_req_id
    )
    returning * into v_ev_fu;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev_fu) || jsonb_build_object('performed_by_name', v_actor_name));

    select min(due_at) into v_next_fu_at
    from public.admission_lead_followups
    where institution_id = v_inst and lead_id = p_lead_id and status = 'OPEN' and due_at is not null;

    update public.admission_leads
    set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
    where id = p_lead_id and institution_id = v_inst;

    perform public.admissions_crm_write_required_audit(
      'FOLLOWUP_SCHEDULED', 'ADMISSION_LEAD_FOLLOWUP', v_followup.id, null,
      jsonb_build_object('lead_id', p_lead_id, 'follow_up_type', 'CALL', 'due_at', p_followup_due_at)
    );
  end if;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CALL_LOGGED', 'ADMISSION_LEAD_CALL', v_call.id, null,
    jsonb_build_object('lead_id', p_lead_id, 'outcome', p_outcome, 'duration_seconds', p_duration_seconds)
  );

  return jsonb_build_object(
    'call', to_jsonb(v_call),
    'staff_name', v_actor_name,
    'lead_status', v_next_status,
    'next_follow_up_at', v_next_fu_at,
    'created_followup', case when v_followup.id is not null then to_jsonb(v_followup) else null end,
    'crm_events', v_events,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_log_call(uuid, text, timestamptz, integer, text, boolean, timestamptz, text, text)
  from public, anon;
grant execute on function public.admissions_crm_log_call(uuid, text, timestamptz, integer, text, boolean, timestamptz, text, text)
  to authenticated;

-- 7b. Atomic addLeadFollowup (completed interaction or internal note + status + optional OPEN next followup + audit)
create or replace function public.admissions_crm_add_followup_interaction(
  p_lead_id uuid,
  p_follow_up_type text,
  p_summary text,
  p_outcome text default null,
  p_occurred_at timestamptz default null,
  p_next_follow_up_at timestamptz default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_lead public.admission_leads%rowtype;
  v_fu public.admission_lead_followups%rowtype;
  v_next_open_fu public.admission_lead_followups%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_ev_status public.admission_lead_crm_events%rowtype;
  v_ev_next public.admission_lead_crm_events%rowtype;
  v_events jsonb := '[]'::jsonb;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_summary text := btrim(coalesce(p_summary, ''));
  v_outcome text := nullif(btrim(coalesce(p_outcome, '')), '');
  v_occurred_at timestamptz := coalesce(p_occurred_at, now());
  v_is_note boolean;
  v_counts_as_contact boolean;
  v_next_status text;
  v_next_fu_at timestamptz;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if p_follow_up_type not in ('CALL', 'WHATSAPP', 'EMAIL', 'IN_PERSON', 'OTHER') then
    raise exception 'ADMISSIONS_VALIDATION: invalid follow-up type';
  end if;
  if length(v_summary) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: summary is required';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_req_id is not null then
    select * into v_fu
    from public.admission_lead_followups
    where institution_id = v_inst and client_request_id = v_req_id
    limit 1;
    if found then
      if v_fu.lead_id is distinct from p_lead_id then
        raise exception 'ADMISSIONS_CONFLICT: duplicate client request id for another lead';
      end if;
      select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('performed_by_name', v_actor_name) order by e.performed_at desc), '[]'::jsonb)
      into v_events
      from public.admission_lead_crm_events e
      where e.institution_id = v_inst and e.client_request_id = v_req_id;

      return jsonb_build_object(
        'followup', to_jsonb(v_fu),
        'staff_name', v_actor_name,
        'lead_status', v_lead.status,
        'next_follow_up_at', v_lead.next_follow_up_at,
        'created_open_followup', null,
        'crm_events', v_events,
        'idempotent_replay', true
      );
    end if;
  end if;

  if v_lead.status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    raise exception 'ADMISSIONS_VALIDATION: Follow-ups cannot be added to terminal leads.';
  end if;

  v_is_note := (p_follow_up_type = 'OTHER' and v_summary like 'Note:%');
  v_counts_as_contact := (coalesce(v_outcome, '') <> 'INITIATED') and not v_is_note;

  insert into public.admission_lead_followups (
    institution_id, lead_id, follow_up_type, summary, outcome,
    occurred_at, next_follow_up_at, created_by, status, due_at,
    completed_at, completed_by, updated_by, scope_id, client_request_id
  ) values (
    v_inst, p_lead_id, p_follow_up_type, v_summary, v_outcome,
    v_occurred_at, p_next_follow_up_at, v_uid, 'COMPLETED', v_occurred_at,
    v_occurred_at, v_uid, v_uid, v_scope, v_req_id
  )
  returning * into v_fu;

  if v_is_note then
    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, followup_id, remarks, performed_by, performed_at, client_request_id
    ) values (
      v_inst, p_lead_id, 'NOTE_ADDED', v_fu.id, v_summary, v_uid, v_occurred_at, v_req_id
    )
    returning * into v_ev;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name));
  end if;

  v_next_status := v_lead.status;
  if v_counts_as_contact then
    if v_lead.status = 'NEW' then
      v_next_status := 'CONTACTED';
    elsif v_lead.status in ('CONTACTED', 'QUALIFIED') then
      v_next_status := 'FOLLOW_UP';
    end if;
  end if;

  -- Keep OPEN follow-ups and admission_leads.next_follow_up_at synchronized when nextFollowUpAt is supplied
  if p_next_follow_up_at is not null then
    insert into public.admission_lead_followups (
      institution_id, lead_id, follow_up_type, summary, status, due_at,
      created_by, updated_by, scope_id, client_request_id
    ) values (
      v_inst, p_lead_id, p_follow_up_type, v_summary, 'OPEN', p_next_follow_up_at,
      v_uid, v_uid, v_scope,
      case when v_req_id is not null then v_req_id || ':next' else null end
    )
    returning * into v_next_open_fu;

    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, followup_id, to_value, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'FOLLOW_UP_CREATED', v_next_open_fu.id,
      to_char(p_next_follow_up_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      v_summary, v_uid, v_req_id
    )
    returning * into v_ev_next;
    v_events := v_events || jsonb_build_array(to_jsonb(v_ev_next) || jsonb_build_object('performed_by_name', v_actor_name));
  end if;

  select min(due_at) into v_next_fu_at
  from public.admission_lead_followups
  where institution_id = v_inst and lead_id = p_lead_id and status = 'OPEN' and due_at is not null;

  if v_next_status is distinct from v_lead.status or v_next_fu_at is distinct from v_lead.next_follow_up_at then
    update public.admission_leads
    set status = v_next_status,
        next_follow_up_at = v_next_fu_at,
        updated_by = v_uid,
        updated_at = now()
    where id = p_lead_id and institution_id = v_inst;

    if v_next_status is distinct from v_lead.status then
      insert into public.admission_lead_crm_events (
        institution_id, lead_id, event_type, from_value, to_value, remarks, performed_by, client_request_id
      ) values (
        v_inst, p_lead_id, 'STATUS_CHANGED', v_lead.status, v_next_status,
        'Updated after follow-up interaction.', v_uid, v_req_id
      )
      returning * into v_ev_status;
      v_events := v_events || jsonb_build_array(to_jsonb(v_ev_status) || jsonb_build_object('performed_by_name', v_actor_name));
    end if;
  else
    update public.admission_leads
    set updated_by = v_uid, updated_at = now()
    where id = p_lead_id and institution_id = v_inst;
  end if;

  perform public.admissions_crm_write_required_audit(
    'LEAD_FOLLOWUP_ADDED', 'ADMISSION_LEAD', p_lead_id, null,
    jsonb_build_object('followup_id', v_fu.id, 'follow_up_type', v_fu.follow_up_type, 'occurred_at', v_fu.occurred_at)
  );

  return jsonb_build_object(
    'followup', to_jsonb(v_fu),
    'staff_name', v_actor_name,
    'lead_status', v_next_status,
    'next_follow_up_at', v_next_fu_at,
    'created_open_followup', case when v_next_open_fu.id is not null then to_jsonb(v_next_open_fu) else null end,
    'crm_events', v_events,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_add_followup_interaction(uuid, text, text, text, timestamptz, timestamptz, text)
  from public, anon;
grant execute on function public.admissions_crm_add_followup_interaction(uuid, text, text, text, timestamptz, timestamptz, text)
  to authenticated;

-- 7c. Atomic internal note on ANY visible lead (including terminal leads)
create or replace function public.admissions_crm_add_note(
  p_lead_id uuid,
  p_note text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_lead public.admission_leads%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_fu public.admission_lead_followups%rowtype;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_text text := btrim(coalesce(p_note, ''));
  v_summary text;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if length(v_text) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: note text is required';
  end if;
  v_summary := case when v_text like 'Note:%' then v_text else 'Note: ' || v_text end;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_req_id is not null then
    select * into v_ev
    from public.admission_lead_crm_events
    where institution_id = v_inst and client_request_id = v_req_id and event_type = 'NOTE_ADDED'
    limit 1;
    if found then
      if v_ev.followup_id is not null then
        select * into v_fu
        from public.admission_lead_followups
        where id = v_ev.followup_id and institution_id = v_inst
        limit 1;
      end if;
      return jsonb_build_object(
        'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
        'followup', case when v_fu.id is not null then to_jsonb(v_fu) else null end,
        'staff_name', v_actor_name,
        'idempotent_replay', true
      );
    end if;
  end if;

  if v_lead.status not in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    insert into public.admission_lead_followups (
      institution_id, lead_id, follow_up_type, summary, occurred_at,
      created_by, status, due_at, completed_at, completed_by, updated_by, scope_id, client_request_id
    ) values (
      v_inst, p_lead_id, 'OTHER', v_summary, now(),
      v_uid, 'COMPLETED', now(), now(), v_uid, v_uid, v_scope, v_req_id
    )
    returning * into v_fu;
  end if;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, 'NOTE_ADDED', v_fu.id, v_summary, v_uid, v_req_id
  )
  returning * into v_ev;

  perform public.admissions_crm_write_required_audit(
    'LEAD_NOTE_ADDED', 'ADMISSION_LEAD', p_lead_id, null,
    jsonb_build_object('crm_event_id', v_ev.id, 'followup_id', v_fu.id)
  );

  return jsonb_build_object(
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
    'followup', case when v_fu.id is not null then to_jsonb(v_fu) else null end,
    'staff_name', v_actor_name,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_add_note(uuid, text, text) from public, anon;
grant execute on function public.admissions_crm_add_note(uuid, text, text) to authenticated;

-- 7d. Atomic schedule / reschedule / cancel / complete follow-ups
create or replace function public.admissions_crm_schedule_followup(
  p_lead_id uuid,
  p_follow_up_type text,
  p_summary text,
  p_due_at timestamptz,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_lead public.admission_leads%rowtype;
  v_fu public.admission_lead_followups%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_summary text := btrim(coalesce(p_summary, ''));
  v_next_fu_at timestamptz;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if p_follow_up_type not in ('CALL', 'WHATSAPP', 'EMAIL', 'IN_PERSON', 'OTHER') then
    raise exception 'ADMISSIONS_VALIDATION: invalid follow-up type';
  end if;
  if length(v_summary) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: summary is required';
  end if;
  if p_due_at is null then
    raise exception 'ADMISSIONS_VALIDATION: due date/time is required';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_req_id is not null then
    select * into v_fu
    from public.admission_lead_followups
    where institution_id = v_inst and client_request_id = v_req_id
    limit 1;
    if found then
      if v_fu.lead_id is distinct from p_lead_id then
        raise exception 'ADMISSIONS_CONFLICT: duplicate client request id for another lead';
      end if;
      return jsonb_build_object(
        'followup', to_jsonb(v_fu),
        'staff_name', v_actor_name,
        'next_follow_up_at', v_lead.next_follow_up_at,
        'crm_event', null,
        'idempotent_replay', true
      );
    end if;
  end if;

  if v_lead.status in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED') then
    raise exception 'ADMISSIONS_VALIDATION: Follow-ups cannot be scheduled on terminal leads.';
  end if;

  insert into public.admission_lead_followups (
    institution_id, lead_id, follow_up_type, summary, status, due_at,
    created_by, updated_by, scope_id, client_request_id
  ) values (
    v_inst, p_lead_id, p_follow_up_type, v_summary, 'OPEN', p_due_at,
    v_uid, v_uid, v_scope, v_req_id
  )
  returning * into v_fu;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, to_value, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, 'FOLLOW_UP_CREATED', v_fu.id,
    to_char(p_due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    v_summary, v_uid, v_req_id
  )
  returning * into v_ev;

  select min(due_at) into v_next_fu_at
  from public.admission_lead_followups
  where institution_id = v_inst and lead_id = p_lead_id and status = 'OPEN' and due_at is not null;

  update public.admission_leads
  set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
  where id = p_lead_id and institution_id = v_inst;

  perform public.admissions_crm_write_required_audit(
    'FOLLOWUP_SCHEDULED', 'ADMISSION_LEAD_FOLLOWUP', v_fu.id, null,
    jsonb_build_object('lead_id', p_lead_id, 'follow_up_type', p_follow_up_type, 'due_at', p_due_at)
  );

  return jsonb_build_object(
    'followup', to_jsonb(v_fu),
    'staff_name', v_actor_name,
    'next_follow_up_at', v_next_fu_at,
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_schedule_followup(uuid, text, text, timestamptz, text)
  from public, anon;
grant execute on function public.admissions_crm_schedule_followup(uuid, text, text, timestamptz, text)
  to authenticated;

-- Upgrade admissions_complete_lead_followup to enforce lead visibility + write CRM event + sync next_follow_up_at + audit atomically
create or replace function public.admissions_crm_complete_followup(
  p_followup_id uuid,
  p_outcome text default null,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_lead_followups%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_next_fu_at timestamptz;
begin
  perform public._admissions_crm_resolve_actor_scope();

  select * into v_row
  from public.admission_lead_followups
  where id = p_followup_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if not public.admissions_lead_id_visible(v_row.lead_id)
     or not public.operational_scope_visible(v_row.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_row.status = 'COMPLETED' then
    select min(due_at) into v_next_fu_at
    from public.admission_lead_followups
    where institution_id = v_inst and lead_id = v_row.lead_id and status = 'OPEN' and due_at is not null;
    return jsonb_build_object(
      'followup', to_jsonb(v_row),
      'staff_name', v_actor_name,
      'next_follow_up_at', v_next_fu_at,
      'crm_event', null,
      'idempotent_replay', true
    );
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'ADMISSIONS_VALIDATION: only open follow-ups can be completed';
  end if;

  update public.admission_lead_followups
  set status = 'COMPLETED',
      outcome = coalesce(nullif(btrim(coalesce(p_outcome, '')), ''), outcome, 'Completed'),
      summary = case
        when p_remarks is not null and length(btrim(p_remarks)) > 0
          then btrim(p_remarks)
        else summary
      end,
      completed_at = now(),
      completed_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = p_followup_id
  returning * into v_row;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, to_value, remarks, performed_by
  ) values (
    v_inst, v_row.lead_id, 'FOLLOW_UP_COMPLETED', v_row.id,
    nullif(btrim(coalesce(p_outcome, '')), ''),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    v_uid
  )
  returning * into v_ev;

  select min(due_at) into v_next_fu_at
  from public.admission_lead_followups
  where institution_id = v_inst and lead_id = v_row.lead_id and status = 'OPEN' and due_at is not null;

  update public.admission_leads
  set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
  where id = v_row.lead_id and institution_id = v_inst and deleted_at is null;

  perform public.admissions_crm_write_required_audit(
    'FOLLOWUP_COMPLETED', 'ADMISSION_LEAD_FOLLOWUP', v_row.id, null,
    jsonb_build_object('outcome', v_row.outcome, 'lead_id', v_row.lead_id)
  );

  return jsonb_build_object(
    'followup', to_jsonb(v_row),
    'staff_name', v_actor_name,
    'next_follow_up_at', v_next_fu_at,
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_complete_followup(uuid, text, text) from public, anon;
grant execute on function public.admissions_crm_complete_followup(uuid, text, text) to authenticated;

create or replace function public.admissions_complete_lead_followup(
  p_followup_id uuid,
  p_outcome text,
  p_remarks text default null
)
returns public.admission_lead_followups
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_lead_followups%rowtype;
begin
  perform public._admissions_crm_resolve_actor_scope();

  select * into v_row
  from public.admission_lead_followups
  where id = p_followup_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if not public.admissions_lead_id_visible(v_row.lead_id)
     or not public.operational_scope_visible(v_row.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;

  if v_row.status = 'COMPLETED' then
    return v_row;
  end if;
  if v_row.status <> 'OPEN' then
    raise exception 'ADMISSIONS_VALIDATION: only open follow-ups can be completed';
  end if;

  update public.admission_lead_followups
  set status = 'COMPLETED',
      outcome = coalesce(nullif(btrim(coalesce(p_outcome, '')), ''), outcome, 'Completed'),
      summary = case
        when p_remarks is not null and length(btrim(p_remarks)) > 0
          then btrim(p_remarks)
        else summary
      end,
      completed_at = now(),
      completed_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = p_followup_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admissions_complete_lead_followup(uuid, text, text) from public, anon;
grant execute on function public.admissions_complete_lead_followup(uuid, text, text) to authenticated;

create or replace function public.admissions_crm_reschedule_followup(
  p_followup_id uuid,
  p_due_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_lead_followups%rowtype;
  v_row public.admission_lead_followups%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_next_fu_at timestamptz;
begin
  perform public._admissions_crm_resolve_actor_scope();
  if p_due_at is null then
    raise exception 'ADMISSIONS_VALIDATION: due date/time is required';
  end if;

  select * into v_before
  from public.admission_lead_followups
  where id = p_followup_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if not public.admissions_lead_id_visible(v_before.lead_id)
     or not public.operational_scope_visible(v_before.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if v_before.status <> 'OPEN' then
    raise exception 'ADMISSIONS_VALIDATION: Only open follow-ups can be rescheduled.';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  update public.admission_lead_followups
  set due_at = p_due_at, updated_by = v_uid, updated_at = now()
  where id = p_followup_id
  returning * into v_row;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, from_value, to_value, performed_by
  ) values (
    v_inst, v_row.lead_id, 'FOLLOW_UP_RESCHEDULED', v_row.id,
    case when v_before.due_at is not null then to_char(v_before.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') else null end,
    to_char(p_due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    v_uid
  )
  returning * into v_ev;

  select min(due_at) into v_next_fu_at
  from public.admission_lead_followups
  where institution_id = v_inst and lead_id = v_row.lead_id and status = 'OPEN' and due_at is not null;

  update public.admission_leads
  set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
  where id = v_row.lead_id and institution_id = v_inst and deleted_at is null;

  perform public.admissions_crm_write_required_audit(
    'FOLLOWUP_RESCHEDULED', 'ADMISSION_LEAD_FOLLOWUP', v_row.id,
    jsonb_build_object('due_at', v_before.due_at),
    jsonb_build_object('due_at', p_due_at)
  );

  return jsonb_build_object(
    'followup', to_jsonb(v_row),
    'next_follow_up_at', v_next_fu_at,
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name)
  );
end;
$$;

revoke all on function public.admissions_crm_reschedule_followup(uuid, timestamptz) from public, anon;
grant execute on function public.admissions_crm_reschedule_followup(uuid, timestamptz) to authenticated;

create or replace function public.admissions_crm_cancel_followup(
  p_followup_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_lead_followups%rowtype;
  v_row public.admission_lead_followups%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_next_fu_at timestamptz;
begin
  perform public._admissions_crm_resolve_actor_scope();
  if length(v_reason) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: cancel reason is required';
  end if;

  select * into v_before
  from public.admission_lead_followups
  where id = p_followup_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if not public.admissions_lead_id_visible(v_before.lead_id)
     or not public.operational_scope_visible(v_before.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: follow-up was not found';
  end if;
  if v_before.status <> 'OPEN' then
    raise exception 'ADMISSIONS_VALIDATION: Only open follow-ups can be cancelled.';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  update public.admission_lead_followups
  set status = 'CANCELLED',
      cancelled_at = now(),
      cancelled_by = v_uid,
      updated_by = v_uid,
      updated_at = now(),
      outcome = v_reason
  where id = p_followup_id
  returning * into v_row;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, followup_id, remarks, performed_by
  ) values (
    v_inst, v_row.lead_id, 'FOLLOW_UP_CANCELLED', v_row.id, v_reason, v_uid
  )
  returning * into v_ev;

  select min(due_at) into v_next_fu_at
  from public.admission_lead_followups
  where institution_id = v_inst and lead_id = v_row.lead_id and status = 'OPEN' and due_at is not null;

  update public.admission_leads
  set next_follow_up_at = v_next_fu_at, updated_by = v_uid, updated_at = now()
  where id = v_row.lead_id and institution_id = v_inst and deleted_at is null;

  perform public.admissions_crm_write_required_audit(
    'FOLLOWUP_CANCELLED', 'ADMISSION_LEAD_FOLLOWUP', v_row.id, null,
    jsonb_build_object('reason', v_reason)
  );

  return jsonb_build_object(
    'followup', to_jsonb(v_row),
    'next_follow_up_at', v_next_fu_at,
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name)
  );
end;
$$;

revoke all on function public.admissions_crm_cancel_followup(uuid, text) from public, anon;
grant execute on function public.admissions_crm_cancel_followup(uuid, text) to authenticated;

-- 7e. Atomic CRM Task create / complete / status change
create or replace function public.admissions_crm_create_task(
  p_lead_id uuid default null,
  p_title text default '',
  p_description text default null,
  p_assigned_to_user_id uuid default null,
  p_due_at timestamptz default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_scope uuid;
  v_assignee uuid := coalesce(p_assigned_to_user_id, v_uid);
  v_title text := btrim(coalesce(p_title, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_task public.admission_crm_tasks%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_assignee_name text;
  v_assignee_email text;
begin
  v_scope := public._admissions_crm_resolve_actor_scope();

  if v_assignee is distinct from v_uid and not public.is_admissions_lead_ops_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: Only a manager can assign tasks to other counsellors.'
      using errcode = '42501';
  end if;
  if length(v_title) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: title is required';
  end if;

  if p_lead_id is not null then
    perform public._admissions_crm_lock_visible_lead(p_lead_id);
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;
  select u.full_name, u.email into v_assignee_name, v_assignee_email
  from public.users u
  where u.id = v_assignee and u.institution_id = v_inst and u.status = 'ACTIVE';
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: select an active assignee from this institution';
  end if;

  if v_req_id is not null then
    select * into v_task
    from public.admission_crm_tasks
    where institution_id = v_inst and client_request_id = v_req_id
    limit 1;
    if found then
      return jsonb_build_object(
        'task', to_jsonb(v_task) || jsonb_build_object('assigned_to_name', v_assignee_name, 'assigned_to_email', v_assignee_email),
        'crm_event', null,
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.admission_crm_tasks (
    institution_id, lead_id, title, description, assigned_to_user_id,
    due_at, status, created_by, updated_by, scope_id, client_request_id
  ) values (
    v_inst, p_lead_id, v_title, v_desc, v_assignee,
    p_due_at, 'OPEN', v_uid, v_uid, v_scope, v_req_id
  )
  returning * into v_task;

  if p_lead_id is not null then
    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, task_id, remarks, performed_by, client_request_id
    ) values (
      v_inst, p_lead_id, 'TASK_CREATED', v_task.id, v_title, v_uid, v_req_id
    )
    returning * into v_ev;
  end if;

  perform public.admissions_crm_write_required_audit(
    'CRM_TASK_CREATED', 'ADMISSION_CRM_TASK', v_task.id, null,
    jsonb_build_object('title', v_title, 'assigned_to_user_id', v_assignee)
  );

  return jsonb_build_object(
    'task', to_jsonb(v_task) || jsonb_build_object('assigned_to_name', v_assignee_name, 'assigned_to_email', v_assignee_email),
    'crm_event', case when v_ev.id is not null then to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name) else null end,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_create_task(uuid, text, text, uuid, timestamptz, text)
  from public, anon;
grant execute on function public.admissions_crm_create_task(uuid, text, text, uuid, timestamptz, text)
  to authenticated;

-- Upgrade admissions_complete_crm_task to also write TASK_COMPLETED event + audit atomically
create or replace function public.admissions_crm_complete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_crm_tasks%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
begin
  perform public._admissions_crm_resolve_actor_scope();

  select * into v_row
  from public.admission_crm_tasks
  where id = p_task_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;
  if not public.operational_scope_visible(v_row.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;

  if not public.is_admissions_lead_ops_manager()
     and v_row.assigned_to_user_id is distinct from v_uid then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access' using errcode = '42501';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_row.status = 'COMPLETED' then
    return jsonb_build_object(
      'task', to_jsonb(v_row),
      'staff_name', v_actor_name,
      'crm_event', null,
      'idempotent_replay', true
    );
  end if;
  if v_row.status not in ('OPEN', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_VALIDATION: only open tasks can be completed';
  end if;

  update public.admission_crm_tasks
  set status = 'COMPLETED',
      completed_at = now(),
      completed_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = p_task_id
  returning * into v_row;

  if v_row.lead_id is not null then
    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, task_id, remarks, performed_by
    ) values (
      v_inst, v_row.lead_id, 'TASK_COMPLETED', v_row.id, v_row.title, v_uid
    )
    returning * into v_ev;
  end if;

  perform public.admissions_crm_write_required_audit(
    'CRM_TASK_COMPLETED', 'ADMISSION_CRM_TASK', v_row.id, null,
    jsonb_build_object('status', 'COMPLETED')
  );

  return jsonb_build_object(
    'task', to_jsonb(v_row),
    'staff_name', v_actor_name,
    'crm_event', case when v_ev.id is not null then to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name) else null end,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_complete_task(uuid) from public, anon;
grant execute on function public.admissions_crm_complete_task(uuid) to authenticated;

create or replace function public.admissions_complete_crm_task(p_task_id uuid)
returns public.admission_crm_tasks
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_crm_tasks%rowtype;
begin
  perform public._admissions_crm_resolve_actor_scope();

  select * into v_row
  from public.admission_crm_tasks
  where id = p_task_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;
  if not public.operational_scope_visible(v_row.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;

  if v_row.status = 'COMPLETED' then
    return v_row;
  end if;
  if v_row.status not in ('OPEN', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_VALIDATION: only open tasks can be completed';
  end if;
  if not public.is_admissions_lead_ops_manager()
     and v_row.assigned_to_user_id is distinct from v_uid then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access' using errcode = '42501';
  end if;

  update public.admission_crm_tasks
  set status = 'COMPLETED',
      completed_at = now(),
      completed_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = p_task_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.admissions_complete_crm_task(uuid) from public, anon;
grant execute on function public.admissions_complete_crm_task(uuid) to authenticated;

create or replace function public.admissions_crm_change_task_status(
  p_task_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_crm_tasks%rowtype;
  v_row public.admission_crm_tasks%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
begin
  perform public._admissions_crm_resolve_actor_scope();
  if p_status not in ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') then
    raise exception 'ADMISSIONS_VALIDATION: invalid task status';
  end if;

  select * into v_before
  from public.admission_crm_tasks
  where id = p_task_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;
  if not public.operational_scope_visible(v_before.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: task was not found';
  end if;
  if not public.is_admissions_lead_ops_manager()
     and v_before.assigned_to_user_id is distinct from v_uid then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access' using errcode = '42501';
  end if;
  if v_before.status in ('COMPLETED', 'CANCELLED') then
    raise exception 'ADMISSIONS_VALIDATION: This task is already closed.';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  update public.admission_crm_tasks
  set status = p_status,
      updated_by = v_uid,
      updated_at = now(),
      completed_at = case when p_status = 'COMPLETED' then now() else completed_at end,
      completed_by = case when p_status = 'COMPLETED' then v_uid else completed_by end
  where id = p_task_id
  returning * into v_row;

  if v_row.lead_id is not null and p_status in ('COMPLETED', 'CANCELLED') then
    insert into public.admission_lead_crm_events (
      institution_id, lead_id, event_type, task_id, remarks, performed_by
    ) values (
      v_inst, v_row.lead_id,
      case when p_status = 'COMPLETED' then 'TASK_COMPLETED' else 'TASK_CANCELLED' end,
      v_row.id, v_row.title, v_uid
    )
    returning * into v_ev;
  end if;

  perform public.admissions_crm_write_required_audit(
    'CRM_TASK_STATUS_CHANGED', 'ADMISSION_CRM_TASK', v_row.id,
    jsonb_build_object('status', v_before.status),
    jsonb_build_object('status', v_row.status)
  );

  return jsonb_build_object(
    'task', to_jsonb(v_row),
    'crm_event', case when v_ev.id is not null then to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name) else null end
  );
end;
$$;

revoke all on function public.admissions_crm_change_task_status(uuid, text) from public, anon;
grant execute on function public.admissions_crm_change_task_status(uuid, text) to authenticated;

-- 7f. Atomic channel open recording (never silently dropped)
create or replace function public.admissions_crm_record_channel_open(
  p_lead_id uuid,
  p_channel text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_ev public.admission_lead_crm_events%rowtype;
  v_actor_name text;
  v_req_id text := nullif(btrim(coalesce(p_client_request_id, '')), '');
  v_event_type text;
  v_remarks text;
begin
  perform public._admissions_crm_resolve_actor_scope();
  v_lead := public._admissions_crm_lock_visible_lead(p_lead_id);

  if p_channel = 'PHONE' then
    v_event_type := 'PHONE_ACTION_OPENED';
    v_remarks := 'Phone dialer opened (outcome not verified).';
  elsif p_channel = 'EMAIL' then
    v_event_type := 'EMAIL_COMPOSE_OPENED';
    v_remarks := 'Email compose opened (not sent by CRM).';
  elsif p_channel = 'WHATSAPP' then
    v_event_type := 'WHATSAPP_OPENED';
    v_remarks := 'WhatsApp deep link opened (not sent by CRM).';
  else
    raise exception 'ADMISSIONS_VALIDATION: invalid channel';
  end if;

  select u.full_name into v_actor_name from public.users u where u.id = v_uid;

  if v_req_id is not null then
    select * into v_ev
    from public.admission_lead_crm_events
    where institution_id = v_inst and client_request_id = v_req_id and event_type = v_event_type
    limit 1;
    if found then
      return jsonb_build_object(
        'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
        'staff_name', v_actor_name,
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.admission_lead_crm_events (
    institution_id, lead_id, event_type, to_value, remarks, performed_by, client_request_id
  ) values (
    v_inst, p_lead_id, v_event_type, p_channel, v_remarks, v_uid, v_req_id
  )
  returning * into v_ev;

  return jsonb_build_object(
    'crm_event', to_jsonb(v_ev) || jsonb_build_object('performed_by_name', v_actor_name),
    'staff_name', v_actor_name,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.admissions_crm_record_channel_open(uuid, text, text) from public, anon;
grant execute on function public.admissions_crm_record_channel_open(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Consolidated Read Snapshot RPC for Lead Detail / Workspace Drawer (1 trip!)
-- ---------------------------------------------------------------------------
create or replace function public.get_lead_crm_snapshot(
  p_lead_id uuid,
  p_event_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_is_ops boolean;
  v_limit integer := least(greatest(coalesce(p_event_limit, 100), 1), 500);
  v_followups jsonb;
  v_calls jsonb;
  v_tasks jsonb;
  v_crm_events jsonb;
  v_assignment_events jsonb;
begin
  if v_uid is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required' using errcode = '42501';
  end if;
  if not public.current_app_user_is_active() or not public.is_admissions_leads_reader() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access' using errcode = '42501';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_inst
    and deleted_at is null;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;
  if not public.admissions_lead_row_visible(v_lead.assigned_to_user_id)
     or not public.operational_scope_visible(v_lead.scope_id) then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;

  v_is_ops := public.is_admissions_lead_ops_manager();

  select coalesce(jsonb_agg(row_json order by occurred_at desc), '[]'::jsonb)
  into v_followups
  from (
    select
      f.occurred_at,
      to_jsonb(f) || jsonb_build_object('created_by_name', u.full_name) as row_json
    from public.admission_lead_followups f
    left join public.users u on u.id = f.created_by and u.institution_id = v_inst
    where f.institution_id = v_inst
      and f.lead_id = p_lead_id
      and public.operational_scope_visible(f.scope_id)
    order by f.occurred_at desc
    limit 200
  ) q;

  select coalesce(jsonb_agg(row_json order by called_at desc), '[]'::jsonb)
  into v_calls
  from (
    select
      c.called_at,
      to_jsonb(c) || jsonb_build_object('staff_name', u.full_name) as row_json
    from public.admission_lead_calls c
    left join public.users u on u.id = c.staff_user_id and u.institution_id = v_inst
    where c.institution_id = v_inst
      and c.lead_id = p_lead_id
      and public.operational_scope_visible(c.scope_id)
    order by c.called_at desc
    limit 200
  ) q;

  select coalesce(jsonb_agg(row_json order by due_at asc nulls last), '[]'::jsonb)
  into v_tasks
  from (
    select
      t.due_at,
      to_jsonb(t) || jsonb_build_object(
        'assigned_to_name', u.full_name,
        'assigned_to_email', u.email,
        'lead_number', v_lead.lead_number,
        'lead_first_name', v_lead.first_name,
        'lead_middle_name', v_lead.middle_name,
        'lead_last_name', v_lead.last_name
      ) as row_json
    from public.admission_crm_tasks t
    left join public.users u on u.id = t.assigned_to_user_id and u.institution_id = v_inst
    where t.institution_id = v_inst
      and t.lead_id = p_lead_id
      and (v_is_ops or t.assigned_to_user_id = v_uid or t.created_by = v_uid)
      and public.operational_scope_visible(t.scope_id)
    order by t.due_at asc nulls last
    limit 200
  ) q;

  select coalesce(jsonb_agg(row_json order by performed_at desc), '[]'::jsonb)
  into v_crm_events
  from (
    select
      e.performed_at,
      to_jsonb(e) || jsonb_build_object('performed_by_name', u.full_name) as row_json
    from public.admission_lead_crm_events e
    left join public.users u on u.id = e.performed_by and u.institution_id = v_inst
    where e.institution_id = v_inst
      and e.lead_id = p_lead_id
    order by e.performed_at desc
    limit v_limit
  ) q;

  select coalesce(jsonb_agg(row_json order by performed_at desc), '[]'::jsonb)
  into v_assignment_events
  from (
    select
      a.performed_at,
      to_jsonb(a) || jsonb_build_object(
        'performed_by_name', p.full_name,
        'previous_owner_name', prev.full_name,
        'new_owner_name', next_u.full_name
      ) as row_json
    from public.admission_lead_assignment_events a
    left join public.users p on p.id = a.performed_by and p.institution_id = v_inst
    left join public.users prev on prev.id = a.previous_owner_user_id and prev.institution_id = v_inst
    left join public.users next_u on next_u.id = a.new_owner_user_id and next_u.institution_id = v_inst
    where a.institution_id = v_inst
      and a.lead_id = p_lead_id
    order by a.performed_at desc
    limit 100
  ) q;

  return jsonb_build_object(
    'followups', v_followups,
    'calls', v_calls,
    'tasks', v_tasks,
    'crm_events', v_crm_events,
    'assignment_events', v_assignment_events
  );
end;
$$;

revoke all on function public.get_lead_crm_snapshot(uuid, integer) from public, anon;
grant execute on function public.get_lead_crm_snapshot(uuid, integer) to authenticated;
