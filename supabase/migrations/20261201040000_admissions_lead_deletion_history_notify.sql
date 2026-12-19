-- Lead deletion enhancement:
-- 1) Immutable deletion event history (delete→restore→delete cycles)
-- 2) Extend archive_admission_lead with actor role, bulk op id, DB audit
-- 3) Mark restoration on deletion events
-- 4) Allow LEAD_DELETED on notification_events
-- 5) Institution-scoped admin monitoring RPC (read-only; no purge)

-- ---------------------------------------------------------------------------
-- Immutable deletion history
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_deletion_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  lead_id uuid not null,
  lead_number text not null,
  display_name text not null,
  mobile text,
  email text,
  source text,
  vendor_label text,
  status_before text not null,
  assigned_to_user_id uuid,
  assigned_to_name text,
  created_by_user_id uuid,
  created_by_name text,
  scope_id uuid,
  snapshot jsonb not null default '{}'::jsonb,
  deleted_by uuid not null,
  deleted_by_name text,
  deleted_by_role text,
  deleted_at timestamptz not null default now(),
  deletion_reason text,
  bulk_operation_id uuid,
  recovery_status text not null default 'DELETED'
    check (recovery_status in ('DELETED', 'RESTORED')),
  restored_at timestamptz,
  restored_by uuid,
  restored_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists admission_lead_deletion_events_inst_deleted_idx
  on public.admission_lead_deletion_events (institution_id, deleted_at desc);

create index if not exists admission_lead_deletion_events_lead_deleted_idx
  on public.admission_lead_deletion_events (lead_id, deleted_at desc);

create index if not exists admission_lead_deletion_events_deleted_by_idx
  on public.admission_lead_deletion_events (institution_id, deleted_by, deleted_at desc);

create index if not exists admission_lead_deletion_events_bulk_idx
  on public.admission_lead_deletion_events (institution_id, bulk_operation_id)
  where bulk_operation_id is not null;

create index if not exists admission_lead_deletion_events_reason_idx
  on public.admission_lead_deletion_events (institution_id, deletion_reason, deleted_at desc);

create index if not exists admission_lead_deletion_events_assignee_idx
  on public.admission_lead_deletion_events (institution_id, assigned_to_user_id, deleted_at desc);

alter table public.admission_lead_deletion_events enable row level security;
alter table public.admission_lead_deletion_events force row level security;

revoke all on table public.admission_lead_deletion_events from public, anon, authenticated;

-- Writers (incl. Admissions Admin) may read institution history; no client writes.
drop policy if exists admission_lead_deletion_events_select_writer on public.admission_lead_deletion_events;
create policy admission_lead_deletion_events_select_writer
  on public.admission_lead_deletion_events
  for select
  to authenticated
  using (
    public.is_global_super_admin()
    or (
      public.is_admissions_leads_writer()
      and institution_id = public.current_app_user_institution_id()
    )
  );

grant select on table public.admission_lead_deletion_events to authenticated;

comment on table public.admission_lead_deletion_events is
  'Append-only lead deletion history. Current recovery snapshot remains on admission_deleted_leads.';

-- Block authenticated/anon mutation of history rows.
create or replace function public.admission_lead_deletion_events_guard_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.admissions_is_client_write() then
    raise exception
      'ADMISSIONS_FORBIDDEN: lead deletion history is immutable and RPC-managed only'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists admission_lead_deletion_events_guard_immutable
  on public.admission_lead_deletion_events;
create trigger admission_lead_deletion_events_guard_immutable
before insert or update or delete on public.admission_lead_deletion_events
for each row execute function public.admission_lead_deletion_events_guard_immutable();

revoke all on function public.admission_lead_deletion_events_guard_immutable() from public, anon, authenticated;

-- Snapshot helpers on current archive row (non-destructive additive columns)
alter table public.admission_deleted_leads
  add column if not exists deleted_by_role text,
  add column if not exists bulk_operation_id uuid,
  add column if not exists created_by_user_id uuid,
  add column if not exists created_by_name text,
  add column if not exists vendor_label text,
  add column if not exists scope_id uuid,
  add column if not exists latest_deletion_event_id uuid;

create index if not exists admission_deleted_leads_deleted_by_idx
  on public.admission_deleted_leads (institution_id, deleted_by, deleted_at desc);

create index if not exists admission_deleted_leads_bulk_idx
  on public.admission_deleted_leads (institution_id, bulk_operation_id)
  where bulk_operation_id is not null;

-- ---------------------------------------------------------------------------
-- Actor role helper for audit / history
-- ---------------------------------------------------------------------------
create or replace function public.admissions_actor_role_label(p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  if p_user_id is null then
    return null;
  end if;

  if exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id
      and ur.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) then
    return 'GLOBAL_SUPER_ADMIN';
  end if;

  if public.is_admissions_module_admin() and p_user_id = auth.uid() then
    return 'MODULE_ADMIN';
  end if;

  select asm.role_code into v_role
  from public.admissions_staff_memberships asm
  where asm.user_id = p_user_id
    and asm.status = 'ACTIVE'
    and asm.institution_id = public.current_app_user_institution_id()
  order by case asm.role_code
    when 'ADMISSIONS_ADMIN' then 1
    when 'ADMISSIONS_MANAGER' then 2
    when 'COUNSELLOR' then 3
    else 9
  end
  limit 1;

  return v_role;
end;
$$;

revoke all on function public.admissions_actor_role_label(uuid) from public, anon, authenticated;
grant execute on function public.admissions_actor_role_label(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Canonical archive RPC (extended)
-- ---------------------------------------------------------------------------
create or replace function public.archive_admission_lead(
  p_lead_id uuid,
  p_deletion_reason text default null,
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
  v_reason text := nullif(btrim(coalesce(p_deletion_reason, '')), '');
  v_event_id uuid;
  v_request_id text := 'lead-archive-' || replace(gen_random_uuid()::text, '-', '');
begin
  if v_actor is null or not public.is_admissions_leads_writer() then
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'message', 'You do not have permission to delete leads.'
    );
  end if;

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

  if v_lead.deleted_at is not null then
    return jsonb_build_object('code', 'ALREADY_ARCHIVED', 'message', 'Lead is already deleted.');
  end if;

  if v_lead.status = 'CONVERTED' or v_lead.converted_application_id is not null then
    return jsonb_build_object(
      'code', 'HAS_APPLICATION',
      'message', 'This lead has an active application and cannot be deleted from the Lead List.'
    );
  end if;

  -- Counsellors: own assigned leads only. Lead-ops managers / module admins: institution.
  if not public.is_admissions_lead_ops_manager()
     and v_lead.assigned_to_user_id is distinct from v_actor then
    return jsonb_build_object(
      'code', 'FORBIDDEN',
      'message', 'You can only delete leads assigned to you.'
    );
  end if;

  select coalesce(u.full_name, u.email) into v_actor_name
  from public.users u
  where u.id = v_actor;

  v_actor_role := public.admissions_actor_role_label(v_actor);

  select u.full_name into v_assignee_name
  from public.users u
  where u.id = v_lead.assigned_to_user_id;

  select coalesce(u.full_name, u.email) into v_created_by_name
  from public.users u
  where u.id = v_lead.created_by;

  -- Prefer non-secret external provider label; fall back to source code.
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
    to_jsonb(v_lead) || jsonb_build_object('deletion_reason', v_reason),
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

  -- Mandatory audit persistence inside the same transaction as soft-delete.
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
    'scopeId', v_lead.scope_id
  );
end;
$$;

revoke all on function public.archive_admission_lead(uuid, text) from public, anon, authenticated;
revoke all on function public.archive_admission_lead(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.archive_admission_lead(uuid, text) to authenticated;
grant execute on function public.archive_admission_lead(uuid, text, uuid) to authenticated;

comment on function public.archive_admission_lead(uuid, text, uuid) is
  'Soft-delete lead, upsert recovery snapshot, append immutable deletion event, and write LEAD_DELETED audit atomically.';

-- ---------------------------------------------------------------------------
-- Mark deletion events restored (called from restore RPC wrapper path)
-- ---------------------------------------------------------------------------
create or replace function public.mark_admission_lead_deletion_events_restored(
  p_lead_id uuid,
  p_restored_by uuid default auth.uid()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if p_lead_id is null or p_restored_by is null then
    return;
  end if;

  select coalesce(u.full_name, u.email) into v_name
  from public.users u
  where u.id = p_restored_by;

  update public.admission_lead_deletion_events
  set
    recovery_status = 'RESTORED',
    restored_at = now(),
    restored_by = p_restored_by,
    restored_by_name = v_name
  where lead_id = p_lead_id
    and recovery_status = 'DELETED'
    and restored_at is null;
end;
$$;

revoke all on function public.mark_admission_lead_deletion_events_restored(uuid, uuid)
  from public, anon, authenticated;

-- Patch restore RPC to mark history (keep existing body; wrap via create or replace
-- by redefining only the success path is fragile). Instead, attach AFTER UPDATE trigger
-- on admission_leads when deleted_at clears.
create or replace function public.admission_leads_on_restore_mark_deletion_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and old.deleted_at is not null
     and new.deleted_at is null then
    perform public.mark_admission_lead_deletion_events_restored(new.id, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists admission_leads_on_restore_mark_deletion_events on public.admission_leads;
create trigger admission_leads_on_restore_mark_deletion_events
after update of deleted_at on public.admission_leads
for each row execute function public.admission_leads_on_restore_mark_deletion_events();

revoke all on function public.admission_leads_on_restore_mark_deletion_events()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admissions Admin monitoring RPC (institution-scoped, read-only)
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
  v_has_more boolean := false;
begin
  if v_actor is null or v_institution_id is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'message', 'Not authorized.');
  end if;

  -- Admissions Admin / module admin / GSA only (not counsellors/managers).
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

  select count(*) filter (
    where e.deleted_at >= date_trunc('day', now())
      and e.recovery_status = 'DELETED'
  ),
  count(*) filter (
    where e.deleted_at >= date_trunc('month', now())
      and e.recovery_status = 'DELETED'
  )
  into v_today, v_month
  from public.admission_lead_deletion_events e
  where e.institution_id = v_institution_id;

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
        or (e.deleted_at = p_cursor_deleted_at and e.id < coalesce(p_cursor_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
      )
  ),
  statused as (
    select *
    from filtered
    where v_status = 'ALL' or effective_recovery_status = v_status
    order by deleted_at desc, id desc
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(to_jsonb(s) - 'snapshot'), '[]'::jsonb), (count(*) > v_limit)
  into v_items, v_has_more
  from (
    select *
    from statused
    order by deleted_at desc, id desc
    limit v_limit
  ) s;

  return jsonb_build_object(
    'code', 'OK',
    'items', coalesce(v_items, '[]'::jsonb),
    'hasMore', coalesce(v_has_more, false),
    'deletedToday', coalesce(v_today, 0),
    'deletedThisMonth', coalesce(v_month, 0)
  );
end;
$$;

revoke all on function public.list_admissions_deleted_leads_monitor(
  text, uuid, uuid, text, text, text, date, date, uuid, timestamptz, uuid, int
) from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_leads_monitor(
  text, uuid, uuid, text, text, text, date, date, uuid, timestamptz, uuid, int
) to authenticated;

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

  select deleted_at into v_live_deleted_at
  from public.admission_leads
  where id = p_lead_id;

  select coalesce(jsonb_agg(to_jsonb(e) - 'snapshot' order by e.deleted_at desc), '[]'::jsonb)
  into v_events
  from public.admission_lead_deletion_events e
  where e.lead_id = p_lead_id
    and e.institution_id = v_institution_id;

  return jsonb_build_object(
    'code', 'OK',
    'archive', to_jsonb(v_archive),
    'events', v_events,
    'recoveryStatus', case when v_live_deleted_at is null then 'RESTORED' else 'DELETED' end
  );
end;
$$;

revoke all on function public.get_admissions_deleted_lead_detail(uuid) from public, anon, authenticated;
grant execute on function public.get_admissions_deleted_lead_detail(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Notification event key: LEAD_DELETED
-- ---------------------------------------------------------------------------
alter table public.notification_events
  drop constraint if exists notification_events_key_check;

alter table public.notification_events
  add constraint notification_events_key_check check (event_key in (
    'TIMETABLE_CREATED',
    'TIMETABLE_UPDATED',
    'TIMETABLE_CANCELLED',
    'TIMETABLE_RESCHEDULED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_UPDATED',
    'MARKS_PUBLISHED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    'NEW_LEAD_RECEIVED',
    'LEAD_ASSIGNED',
    'LEAD_REASSIGNED',
    'FOLLOWUP_DUE',
    'FOLLOWUP_OVERDUE',
    'APPLICATION_SUBMITTED',
    'APPLICATION_STATUS_CHANGED',
    'INTERVIEW_SCHEDULED',
    'INTERVIEW_RESCHEDULED',
    'ASSESSMENT_PENDING',
    'ADMISSION_STATUS_CHANGED',
    'EMAIL_DELIVERY_FAILURE',
    'WHATSAPP_DELIVERY_FAILURE',
    'WEBSITE_INTEGRATION_FAILURE',
    'SYSTEM_WORKFLOW_FAILURE',
    'DUPLICATE_LEAD_DETECTED',
    'IMPORT_LEAD_SUMMARY',
    'LEAD_DELETED'
  ));

comment on constraint notification_events_key_check on public.notification_events is
  'Includes LEAD_DELETED for Admissions Admin + Super Admin deletion alerts.';
