-- P0 hardening for lead deletion: admin-only history RLS, notify-intent outbox,
-- canonical archive RPC (reason codes), monitor KPI fixes, actor-role grant lockdown.

-- ---------------------------------------------------------------------------
-- 1) Restrict deletion history + archive snapshot SELECT to admins only
-- ---------------------------------------------------------------------------
drop policy if exists admission_lead_deletion_events_select_writer
  on public.admission_lead_deletion_events;

create policy admission_lead_deletion_events_select_admin
  on public.admission_lead_deletion_events
  for select
  to authenticated
  using (
    public.is_global_super_admin()
    or public.is_admissions_module_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships asm
      where asm.user_id = (select auth.uid())
        and asm.institution_id = admission_lead_deletion_events.institution_id
        and asm.status = 'ACTIVE'
        and asm.role_code = 'ADMISSIONS_ADMIN'
    )
  );

drop policy if exists admission_deleted_leads_select_writer on public.admission_deleted_leads;

create policy admission_deleted_leads_select_admin
  on public.admission_deleted_leads
  for select
  to authenticated
  using (
    public.is_global_super_admin()
    or public.is_admissions_module_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships asm
      where asm.user_id = (select auth.uid())
        and asm.institution_id = admission_deleted_leads.institution_id
        and asm.status = 'ACTIVE'
        and asm.role_code = 'ADMISSIONS_ADMIN'
    )
  );

-- Inserts remain RPC-only via SECURITY DEFINER; keep writer insert for compatibility.
drop policy if exists admission_deleted_leads_insert_writer on public.admission_deleted_leads;
create policy admission_deleted_leads_insert_writer
  on public.admission_deleted_leads
  for insert
  to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_leads_writer()
  );

-- Do not expose admissions_actor_role_label to authenticated clients.
revoke all on function public.admissions_actor_role_label(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Notify intent outbox (service_role / SECURITY DEFINER only)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_deletion_notify_intents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  scope_id uuid,
  kind text not null check (kind in ('SINGLE', 'BULK')),
  deletion_event_id uuid,
  bulk_operation_id uuid,
  lead_id uuid,
  lead_number text,
  actor_user_id uuid not null,
  actor_role text,
  reason text not null,
  deleted_at timestamptz not null,
  deleted_count int not null default 1,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED', 'DEFERRED')),
  attempts int not null default 0,
  last_error text,
  dedupe_key text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_lead_deletion_notify_intents_inst_dedupe unique (institution_id, dedupe_key)
);

create unique index if not exists admission_lead_deletion_notify_intents_event_uidx
  on public.admission_lead_deletion_notify_intents (deletion_event_id)
  where deletion_event_id is not null;

create index if not exists admission_lead_deletion_notify_intents_status_created_idx
  on public.admission_lead_deletion_notify_intents (status, created_at);

create index if not exists admission_lead_deletion_notify_intents_bulk_idx
  on public.admission_lead_deletion_notify_intents (bulk_operation_id)
  where bulk_operation_id is not null;

create index if not exists admission_lead_deletion_notify_intents_event_idx
  on public.admission_lead_deletion_notify_intents (deletion_event_id)
  where deletion_event_id is not null;

alter table public.admission_lead_deletion_notify_intents enable row level security;
alter table public.admission_lead_deletion_notify_intents force row level security;

revoke all on table public.admission_lead_deletion_notify_intents from public, anon, authenticated;

drop trigger if exists admission_lead_deletion_notify_intents_set_updated_at
  on public.admission_lead_deletion_notify_intents;
create trigger admission_lead_deletion_notify_intents_set_updated_at
before update on public.admission_lead_deletion_notify_intents
for each row execute function public.set_updated_at();

grant select, insert, update on table public.admission_lead_deletion_notify_intents to service_role;

comment on table public.admission_lead_deletion_notify_intents is
  'Outbox for LEAD_DELETED admin notifications. Consumed by service_role workers; no authenticated access.';

-- ---------------------------------------------------------------------------
-- 3) Canonical archive_admission_lead (reason codes; legacy 2-arg overload removed)
-- ---------------------------------------------------------------------------
drop function if exists public.archive_admission_lead(uuid, text);
drop function if exists public.archive_admission_lead(uuid, text, uuid);

create or replace function public.archive_admission_lead(
  p_lead_id uuid,
  p_reason_code text,
  p_reason_notes text default null,
  p_bulk_operation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_institution_id uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_actor_role text;
  v_display_name text;
  v_assignee_name text;
  v_created_by_name text;
  v_vendor_label text;
  v_now timestamptz := now();
  v_next_status text;
  v_cancel_outcome text;
  v_reason_code text;
  v_notes text;
  v_reason_label text;
  v_reason text;
  v_event_id uuid;
  v_notify_intent_id uuid;
  v_request_id text := 'lead-archive-' || replace(gen_random_uuid()::text, '-', '');
begin
  if v_actor is null or not public.is_admissions_leads_writer() then
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'message', 'You do not have permission to delete leads.'
    );
  end if;

  v_reason_code := upper(btrim(coalesce(p_reason_code, '')));
  if v_reason_code = '' then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Deletion reason is required.'
    );
  end if;

  if v_reason_code not in (
    'DUPLICATE',
    'CREATED_BY_MISTAKE',
    'INVALID_RECORD',
    'NO_LONGER_REQUIRED',
    'TEST_DATA',
    'OTHER'
  ) then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Deletion reason is not allowed.'
    );
  end if;

  v_notes := nullif(left(btrim(coalesce(p_reason_notes, '')), 500), '');
  if v_reason_code = 'OTHER' and v_notes is null then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Provide a note when the reason is Other.'
    );
  end if;

  v_reason_label := case v_reason_code
    when 'DUPLICATE' then 'Duplicate lead'
    when 'CREATED_BY_MISTAKE' then 'Incorrect entry'
    when 'INVALID_RECORD' then 'Invalid contact details'
    when 'NO_LONGER_REQUIRED' then 'No longer required'
    when 'TEST_DATA' then 'Test entry'
    else 'Other'
  end;

  v_reason := case
    when v_reason_code = 'OTHER' then
      case when v_notes is not null then 'Other: ' || v_notes else 'Other' end
    when v_notes is not null then v_reason_label || ': ' || v_notes
    else v_reason_label
  end;

  if p_lead_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'message', 'Lead was not found.');
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_institution_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'message', 'Lead was not found.');
  end if;

  if v_lead.scope_id is not null
     and to_regprocedure('public.operational_scope_visible(uuid)') is not null
     and not public.operational_scope_visible(v_lead.scope_id) then
    return jsonb_build_object('code', 'NOT_FOUND', 'message', 'Lead was not found.');
  end if;

  -- Non-enumerating: unauthorized counsellors see NOT_FOUND before state-specific errors.
  if not public.is_admissions_lead_ops_manager()
     and v_lead.assigned_to_user_id is distinct from v_actor then
    return jsonb_build_object('code', 'NOT_FOUND', 'message', 'Lead was not found.');
  end if;

  if v_lead.deleted_at is not null then
    return jsonb_build_object('code', 'ALREADY_ARCHIVED', 'message', 'Lead is already deleted.');
  end if;

  if v_lead.status = 'CONVERTED' or v_lead.converted_application_id is not null then
    return jsonb_build_object(
      'code', 'HAS_APPLICATION',
      'message', 'This lead has an active application and cannot be deleted from the Lead List.'
    );
  end if;

  select coalesce(u.full_name, u.email) into v_actor_name
  from public.users u
  where u.id = v_actor;

  if exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = v_actor
      and ur.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) then
    v_actor_role := 'GLOBAL_SUPER_ADMIN';
  elsif public.is_admissions_module_admin() then
    v_actor_role := 'MODULE_ADMIN';
  else
    select asm.role_code into v_actor_role
    from public.admissions_staff_memberships asm
    where asm.user_id = v_actor
      and asm.institution_id = v_institution_id
      and asm.status = 'ACTIVE'
    order by case asm.role_code
      when 'ADMISSIONS_ADMIN' then 1
      when 'ADMISSIONS_MANAGER' then 2
      when 'COUNSELLOR' then 3
      else 9
    end
    limit 1;
  end if;

  select u.full_name into v_assignee_name
  from public.users u
  where u.id = v_lead.assigned_to_user_id;

  select coalesce(u.full_name, u.email) into v_created_by_name
  from public.users u
  where u.id = v_lead.created_by;

  v_vendor_label := nullif(btrim(coalesce(v_lead.external_provider, v_lead.source, '')), '');

  v_display_name := btrim(
    coalesce(v_lead.first_name, '') || ' ' || coalesce(v_lead.last_name, '')
  );
  if v_display_name = '' then
    v_display_name := v_lead.lead_number;
  end if;

  if v_lead.status = 'CLOSED'
     or v_lead.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED', 'NOT_INTERESTED') then
    v_next_status := v_lead.status;
  else
    v_next_status := 'CLOSED';
  end if;

  v_cancel_outcome := case
    when v_reason is not null then 'Lead deleted: ' || v_reason
    else 'Lead deleted from Admissions CRM.'
  end;

  insert into public.admission_lead_deletion_events (
    institution_id,
    lead_id,
    lead_number,
    display_name,
    mobile,
    email,
    source,
    vendor_label,
    status_before,
    assigned_to_user_id,
    assigned_to_name,
    created_by_user_id,
    created_by_name,
    scope_id,
    snapshot,
    deleted_by,
    deleted_by_name,
    deleted_by_role,
    deleted_at,
    deletion_reason,
    bulk_operation_id,
    recovery_status
  )
  values (
    v_institution_id,
    v_lead.id,
    v_lead.lead_number,
    v_display_name,
    v_lead.mobile,
    v_lead.email,
    v_lead.source,
    v_vendor_label,
    v_lead.status,
    v_lead.assigned_to_user_id,
    v_assignee_name,
    v_lead.created_by,
    v_created_by_name,
    v_lead.scope_id,
    to_jsonb(v_lead) || jsonb_build_object(
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code,
      'deleted_by_role', v_actor_role,
      'bulk_operation_id', p_bulk_operation_id
    ),
    v_actor,
    v_actor_name,
    v_actor_role,
    v_now,
    v_reason,
    p_bulk_operation_id,
    'DELETED'
  )
  returning id into v_event_id;

  insert into public.admission_deleted_leads (
    institution_id,
    lead_id,
    lead_number,
    display_name,
    mobile,
    email,
    source,
    status_before,
    assigned_to_user_id,
    assigned_to_name,
    programme_id,
    admission_program_offering_id,
    snapshot,
    deleted_by,
    deleted_by_name,
    deleted_at,
    deletion_reason,
    deleted_by_role,
    bulk_operation_id,
    created_by_user_id,
    created_by_name,
    vendor_label,
    scope_id,
    latest_deletion_event_id
  )
  values (
    v_institution_id,
    v_lead.id,
    v_lead.lead_number,
    v_display_name,
    v_lead.mobile,
    v_lead.email,
    v_lead.source,
    v_lead.status,
    v_lead.assigned_to_user_id,
    v_assignee_name,
    v_lead.programme_id,
    v_lead.admission_program_offering_id,
    to_jsonb(v_lead) || jsonb_build_object(
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code
    ),
    v_actor,
    v_actor_name,
    v_now,
    v_reason,
    v_actor_role,
    p_bulk_operation_id,
    v_lead.created_by,
    v_created_by_name,
    v_vendor_label,
    v_lead.scope_id,
    v_event_id
  )
  on conflict (lead_id) do update set
    institution_id = excluded.institution_id,
    lead_number = excluded.lead_number,
    display_name = excluded.display_name,
    mobile = excluded.mobile,
    email = excluded.email,
    source = excluded.source,
    status_before = excluded.status_before,
    assigned_to_user_id = excluded.assigned_to_user_id,
    assigned_to_name = excluded.assigned_to_name,
    programme_id = excluded.programme_id,
    admission_program_offering_id = excluded.admission_program_offering_id,
    snapshot = excluded.snapshot,
    deleted_by = excluded.deleted_by,
    deleted_by_name = excluded.deleted_by_name,
    deleted_at = excluded.deleted_at,
    deletion_reason = excluded.deletion_reason,
    deleted_by_role = excluded.deleted_by_role,
    bulk_operation_id = excluded.bulk_operation_id,
    created_by_user_id = excluded.created_by_user_id,
    created_by_name = excluded.created_by_name,
    vendor_label = excluded.vendor_label,
    scope_id = excluded.scope_id,
    latest_deletion_event_id = excluded.latest_deletion_event_id;

  update public.admission_leads
  set
    status = v_next_status,
    deleted_at = v_now,
    deleted_by = v_actor,
    deletion_reason = v_reason,
    next_follow_up_at = null,
    updated_by = v_actor
  where id = v_lead.id
    and institution_id = v_institution_id
    and deleted_at is null;

  if not found then
    return jsonb_build_object('code', 'ALREADY_ARCHIVED', 'message', 'Lead is already deleted.');
  end if;

  update public.admission_lead_followups
  set
    status = 'CANCELLED',
    cancelled_at = v_now,
    cancelled_by = v_actor,
    updated_by = v_actor,
    updated_at = v_now,
    outcome = v_cancel_outcome
  where institution_id = v_institution_id
    and lead_id = v_lead.id
    and status = 'OPEN';

  update public.admission_crm_tasks
  set
    status = 'CANCELLED',
    updated_by = v_actor,
    updated_at = v_now
  where institution_id = v_institution_id
    and lead_id = v_lead.id
    and status in ('OPEN', 'IN_PROGRESS');

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    before_json,
    after_json,
    reason,
    request_id,
    metadata
  ) values (
    v_institution_id,
    v_actor,
    coalesce(v_actor_role, 'ADMISSIONS_STAFF'),
    'LEAD_DELETED',
    'ADMISSION_LEAD',
    v_lead.id,
    to_jsonb(v_lead),
    jsonb_build_object(
      'deleted_at', v_now,
      'status', v_next_status,
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code,
      'deletion_event_id', v_event_id,
      'bulk_operation_id', p_bulk_operation_id,
      'archived', true
    ),
    v_reason,
    v_request_id,
    jsonb_build_object(
      'module', 'ADMISSIONS',
      'via', 'archive_admission_lead',
      'deletion_event_id', v_event_id
    )
  );

  insert into public.admission_lead_deletion_notify_intents (
    institution_id,
    scope_id,
    kind,
    deletion_event_id,
    bulk_operation_id,
    lead_id,
    lead_number,
    actor_user_id,
    actor_role,
    reason,
    deleted_at,
    deleted_count,
    dedupe_key,
    payload
  )
  values (
    v_institution_id,
    v_lead.scope_id,
    'SINGLE',
    v_event_id,
    p_bulk_operation_id,
    v_lead.id,
    v_lead.lead_number,
    v_actor,
    v_actor_role,
    v_reason,
    v_now,
    1,
    'lead-deleted:' || v_event_id::text,
    jsonb_build_object(
      'deletionEventId', v_event_id,
      'reasonCode', v_reason_code
    )
  )
  returning id into v_notify_intent_id;

  if p_bulk_operation_id is not null then
    insert into public.admission_lead_deletion_notify_intents (
      institution_id,
      scope_id,
      kind,
      bulk_operation_id,
      actor_user_id,
      actor_role,
      reason,
      deleted_at,
      deleted_count,
      dedupe_key,
      payload
    )
    values (
      v_institution_id,
      v_lead.scope_id,
      'BULK',
      p_bulk_operation_id,
      v_actor,
      v_actor_role,
      v_reason,
      v_now,
      1,
      'lead-deleted-bulk:' || p_bulk_operation_id::text,
      jsonb_build_object('bulkOperationId', p_bulk_operation_id)
    )
    on conflict (institution_id, dedupe_key) do update set
      deleted_count = public.admission_lead_deletion_notify_intents.deleted_count + 1,
      actor_user_id = excluded.actor_user_id,
      actor_role = excluded.actor_role,
      reason = excluded.reason,
      deleted_at = excluded.deleted_at,
      scope_id = excluded.scope_id,
      updated_at = now();
  end if;

  return jsonb_build_object(
    'code', 'ARCHIVED',
    'leadId', v_lead.id,
    'status', v_next_status,
    'deletedAt', v_now,
    'deletionReason', v_reason,
    'deletionEventId', v_event_id,
    'bulkOperationId', p_bulk_operation_id,
    'deletedByRole', v_actor_role,
    'leadNumber', v_lead.lead_number,
    'displayName', v_display_name,
    'scopeId', v_lead.scope_id,
    'notifyIntentId', v_notify_intent_id
  );
end;
$$;

revoke all on function public.archive_admission_lead(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.archive_admission_lead(uuid, text, text, uuid) to authenticated;

comment on function public.archive_admission_lead(uuid, text, text, uuid) is
  'Soft-delete lead with structured reason codes. Legacy free-text archive_admission_lead(uuid, text) overload removed.';

-- ---------------------------------------------------------------------------
-- 4) Admissions Admin monitoring RPC (scope filter, KPI timezone, hasMore fix)
-- ---------------------------------------------------------------------------
create or replace function public.list_admissions_deleted_leads_monitor(
  p_search text default null,
  p_deleted_by uuid default null,
  p_assigned_to uuid default null,
  p_source text default null,
  p_reason text default null,
  p_recovery_status text default 'ALL',
  p_deleted_from date default null,
  p_deleted_to date default null,
  p_bulk_operation_id uuid default null,
  p_cursor_deleted_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit int default 25
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_limit int := greatest(1, least(coalesce(p_limit, 25), 100));
  v_status text := upper(coalesce(nullif(btrim(p_recovery_status), ''), 'ALL'));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_source text := nullif(btrim(coalesce(p_source, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_items jsonb := '[]'::jsonb;
  v_today int := 0;
  v_month int := 0;
  v_currently_deleted int := 0;
  v_restored_month int := 0;
  v_has_more boolean := false;
  v_tz text := 'Asia/Kolkata';
  v_day_start timestamptz;
  v_month_start timestamptz;
  v_row_count int := 0;
begin
  if v_actor is null or v_institution_id is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'message', 'Not authorized.');
  end if;

  if not (
    public.is_global_super_admin()
    or public.is_admissions_module_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships asm
      where asm.user_id = v_actor
        and asm.institution_id = v_institution_id
        and asm.status = 'ACTIVE'
        and asm.role_code = 'ADMISSIONS_ADMIN'
    )
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'message', 'Admissions Admin access required.');
  end if;

  if v_status not in ('ALL', 'DELETED', 'RESTORED') then
    v_status := 'ALL';
  end if;

  if to_regprocedure('public.data_protection_institution_timezone(uuid)') is not null then
    v_tz := public.data_protection_institution_timezone(v_institution_id);
  else
    select nullif(btrim(coalesce(i.timezone, '')), '')
    into v_tz
    from public.institutions i
    where i.id = v_institution_id;
    v_tz := coalesce(v_tz, 'Asia/Kolkata');
  end if;

  v_day_start := date_trunc('day', timezone(v_tz, now()));
  v_month_start := date_trunc('month', timezone(v_tz, now()));

  select
    count(*) filter (where timezone(v_tz, e.deleted_at) >= v_day_start),
    count(*) filter (where timezone(v_tz, e.deleted_at) >= v_month_start),
    count(*) filter (
      where e.recovery_status = 'RESTORED'
        and e.restored_at is not null
        and timezone(v_tz, e.restored_at) >= v_month_start
    )
  into v_today, v_month, v_restored_month
  from public.admission_lead_deletion_events e
  where e.institution_id = v_institution_id
    and (
      e.scope_id is null
      or to_regprocedure('public.operational_scope_visible(uuid)') is null
      or public.operational_scope_visible(e.scope_id)
    );

  select count(distinct l.id)
  into v_currently_deleted
  from public.admission_leads l
  where l.institution_id = v_institution_id
    and l.deleted_at is not null
    and (
      l.scope_id is null
      or to_regprocedure('public.operational_scope_visible(uuid)') is null
      or public.operational_scope_visible(l.scope_id)
    );

  with filtered as (
    select
      e.*,
      case
        when l.deleted_at is null then 'RESTORED'
        else e.recovery_status
      end as effective_recovery_status
    from public.admission_lead_deletion_events e
    left join public.admission_leads l on l.id = e.lead_id
    where e.institution_id = v_institution_id
      and (
        e.scope_id is null
        or to_regprocedure('public.operational_scope_visible(uuid)') is null
        or public.operational_scope_visible(e.scope_id)
      )
      and (p_deleted_by is null or e.deleted_by = p_deleted_by)
      and (p_assigned_to is null or e.assigned_to_user_id = p_assigned_to)
      and (p_bulk_operation_id is null or e.bulk_operation_id = p_bulk_operation_id)
      and (v_source is null or e.source ilike v_source or coalesce(e.vendor_label, '') ilike ('%' || v_source || '%'))
      and (v_reason is null or coalesce(e.deletion_reason, '') ilike ('%' || v_reason || '%'))
      and (p_deleted_from is null or e.deleted_at::date >= p_deleted_from)
      and (p_deleted_to is null or e.deleted_at::date <= p_deleted_to)
      and (
        v_search is null
        or e.lead_number ilike ('%' || v_search || '%')
        or e.display_name ilike ('%' || v_search || '%')
        or coalesce(e.mobile, '') ilike ('%' || v_search || '%')
        or coalesce(e.email, '') ilike ('%' || v_search || '%')
        or coalesce(e.deleted_by_name, '') ilike ('%' || v_search || '%')
      )
      and (
        p_cursor_deleted_at is null
        or e.deleted_at < p_cursor_deleted_at
        or (
          e.deleted_at = p_cursor_deleted_at
          and e.id < coalesce(p_cursor_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
        )
      )
  ),
  statused as (
    select *
    from filtered
    where v_status = 'ALL' or effective_recovery_status = v_status
    order by deleted_at desc, id desc
    limit v_limit + 1
  ),
  page as (
    select *
    from statused
    order by deleted_at desc, id desc
    limit v_limit
  )
  select
    coalesce(jsonb_agg(to_jsonb(p) - 'snapshot'), '[]'::jsonb),
    (select count(*) from statused)
  into v_items, v_row_count
  from page p;

  v_has_more := coalesce(v_row_count, 0) > v_limit;

  return jsonb_build_object(
    'code', 'OK',
    'items', coalesce(v_items, '[]'::jsonb),
    'hasMore', v_has_more,
    'deletedToday', coalesce(v_today, 0),
    'deletedThisMonth', coalesce(v_month, 0),
    'deletedTodayEvents', coalesce(v_today, 0),
    'deletedThisMonthEvents', coalesce(v_month, 0),
    'currentlyDeletedLeads', coalesce(v_currently_deleted, 0),
    'restoredEventsThisMonth', coalesce(v_restored_month, 0)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5) Deleted lead detail — admin auth + operational scope on archive row
-- ---------------------------------------------------------------------------
create or replace function public.get_admissions_deleted_lead_detail(p_lead_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_archive public.admission_deleted_leads%rowtype;
  v_events jsonb;
  v_live_deleted_at timestamptz;
begin
  if v_actor is null or v_institution_id is null or p_lead_id is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not (
    public.is_global_super_admin()
    or public.is_admissions_module_admin()
    or exists (
      select 1 from public.admissions_staff_memberships asm
      where asm.user_id = v_actor
        and asm.institution_id = v_institution_id
        and asm.status = 'ACTIVE'
        and asm.role_code = 'ADMISSIONS_ADMIN'
    )
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  select * into v_archive
  from public.admission_deleted_leads
  where lead_id = p_lead_id
    and institution_id = v_institution_id;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if v_archive.scope_id is not null
     and to_regprocedure('public.operational_scope_visible(uuid)') is not null
     and not public.operational_scope_visible(v_archive.scope_id) then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select deleted_at into v_live_deleted_at
  from public.admission_leads
  where id = p_lead_id;

  select coalesce(jsonb_agg(to_jsonb(e) - 'snapshot' order by e.deleted_at desc), '[]'::jsonb)
  into v_events
  from public.admission_lead_deletion_events e
  where e.lead_id = p_lead_id
    and e.institution_id = v_institution_id
    and (
      e.scope_id is null
      or to_regprocedure('public.operational_scope_visible(uuid)') is null
      or public.operational_scope_visible(e.scope_id)
    );

  return jsonb_build_object(
    'code', 'OK',
    'archive', to_jsonb(v_archive),
    'events', v_events,
    'recoveryStatus', case when v_live_deleted_at is null then 'RESTORED' else 'DELETED' end
  );
end;
$$;