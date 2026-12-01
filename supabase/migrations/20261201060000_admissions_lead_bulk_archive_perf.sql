-- PR #384 bulk deletion performance:
-- 1) Skip per-lead SINGLE notify intents when a bulk_operation_id is present
-- 2) Add bounded set-oriented bulk archive RPC (one round-trip per chunk)
-- 3) Durable deletion job table for large / resumable operations
-- Does not edit already-applied migrations.

-- ---------------------------------------------------------------------------
-- Jobs (durable progress; processed by app worker)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_lead_deletion_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  scope_id uuid,
  actor_user_id uuid not null references public.users(id),
  actor_role text,
  reason_code text not null,
  reason_notes text,
  bulk_operation_id uuid not null,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  requested_count integer not null default 0 check (requested_count >= 0),
  processed_count integer not null default 0 check (processed_count >= 0),
  deleted_count integer not null default 0 check (deleted_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  lead_ids uuid[] not null default '{}',
  results jsonb not null default '[]'::jsonb,
  last_error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint admission_lead_deletion_jobs_bulk_unique unique (institution_id, bulk_operation_id),
  constraint admission_lead_deletion_jobs_ids_bounded
    check (cardinality(lead_ids) <= 1000)
);

create index if not exists admission_lead_deletion_jobs_status_idx
  on public.admission_lead_deletion_jobs (status, created_at);

alter table public.admission_lead_deletion_jobs enable row level security;

drop policy if exists admission_lead_deletion_jobs_select_admin on public.admission_lead_deletion_jobs;
create policy admission_lead_deletion_jobs_select_admin
  on public.admission_lead_deletion_jobs
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and (
      public.is_admissions_module_admin()
      or exists (
        select 1
        from public.admissions_staff_memberships asm
        where asm.user_id = auth.uid()
          and asm.institution_id = admission_lead_deletion_jobs.institution_id
          and asm.status = 'ACTIVE'
          and asm.role_code = 'ADMISSIONS_ADMIN'
      )
      or exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = auth.uid()
          and ur.status = 'ACTIVE'
          and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
      )
      or actor_user_id = auth.uid()
    )
  );

revoke all on table public.admission_lead_deletion_jobs from public, anon, authenticated;
grant select on table public.admission_lead_deletion_jobs to authenticated;
grant all on table public.admission_lead_deletion_jobs to service_role;

-- ---------------------------------------------------------------------------
-- Canonical single-lead archive: suppress SINGLE notify intents on bulk ops
-- (BULK summary intent remains the admin-facing alert).
-- ---------------------------------------------------------------------------
create or replace function public.archive_admission_lead(
  p_lead_id uuid,
  p_reason_code text,
  p_reason_notes text,
  p_bulk_operation_id uuid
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
    institution_id, lead_id, lead_number, display_name, mobile, email, source, vendor_label,
    status_before, assigned_to_user_id, assigned_to_name, created_by_user_id, created_by_name,
    scope_id, snapshot, deleted_by, deleted_by_name, deleted_by_role, deleted_at, deletion_reason,
    bulk_operation_id, recovery_status
  )
  values (
    v_institution_id, v_lead.id, v_lead.lead_number, v_display_name, v_lead.mobile, v_lead.email,
    v_lead.source, v_vendor_label, v_lead.status, v_lead.assigned_to_user_id, v_assignee_name,
    v_lead.created_by, v_created_by_name, v_lead.scope_id,
    to_jsonb(v_lead) || jsonb_build_object(
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code,
      'deleted_by_role', v_actor_role,
      'bulk_operation_id', p_bulk_operation_id
    ),
    v_actor, v_actor_name, v_actor_role, v_now, v_reason, p_bulk_operation_id, 'DELETED'
  )
  returning id into v_event_id;

  insert into public.admission_deleted_leads (
    institution_id, lead_id, lead_number, display_name, mobile, email, source, status_before,
    assigned_to_user_id, assigned_to_name, programme_id, admission_program_offering_id, snapshot,
    deleted_by, deleted_by_name, deleted_at, deletion_reason, deleted_by_role, bulk_operation_id,
    created_by_user_id, created_by_name, vendor_label, scope_id, latest_deletion_event_id
  )
  values (
    v_institution_id, v_lead.id, v_lead.lead_number, v_display_name, v_lead.mobile, v_lead.email,
    v_lead.source, v_lead.status, v_lead.assigned_to_user_id, v_assignee_name, v_lead.programme_id,
    v_lead.admission_program_offering_id,
    to_jsonb(v_lead) || jsonb_build_object(
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code
    ),
    v_actor, v_actor_name, v_now, v_reason, v_actor_role, p_bulk_operation_id,
    v_lead.created_by, v_created_by_name, v_vendor_label, v_lead.scope_id, v_event_id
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
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, request_id, metadata
  ) values (
    v_institution_id, v_actor, coalesce(v_actor_role, 'ADMISSIONS_STAFF'), 'LEAD_DELETED',
    'ADMISSION_LEAD', v_lead.id, to_jsonb(v_lead),
    jsonb_build_object(
      'deleted_at', v_now,
      'status', v_next_status,
      'deletion_reason', v_reason,
      'deletion_reason_code', v_reason_code,
      'deletion_event_id', v_event_id,
      'bulk_operation_id', p_bulk_operation_id,
      'archived', true
    ),
    v_reason, v_request_id,
    jsonb_build_object('module', 'ADMISSIONS', 'via', 'archive_admission_lead', 'deletion_event_id', v_event_id)
  );

  -- Bulk operations use one durable BULK summary intent (not N SINGLE alerts).
  if p_bulk_operation_id is null then
    insert into public.admission_lead_deletion_notify_intents (
      institution_id, scope_id, kind, deletion_event_id, bulk_operation_id, lead_id, lead_number,
      actor_user_id, actor_role, reason, deleted_at, deleted_count, dedupe_key, payload
    )
    values (
      v_institution_id, v_lead.scope_id, 'SINGLE', v_event_id, null, v_lead.id, v_lead.lead_number,
      v_actor, v_actor_role, v_reason, v_now, 1, 'lead-deleted:' || v_event_id::text,
      jsonb_build_object('deletionEventId', v_event_id, 'reasonCode', v_reason_code)
    )
    returning id into v_notify_intent_id;
  else
    insert into public.admission_lead_deletion_notify_intents (
      institution_id, scope_id, kind, bulk_operation_id, actor_user_id, actor_role, reason,
      deleted_at, deleted_count, dedupe_key, payload
    )
    values (
      v_institution_id, v_lead.scope_id, 'BULK', p_bulk_operation_id, v_actor, v_actor_role, v_reason,
      v_now, 1, 'lead-deleted-bulk:' || p_bulk_operation_id::text,
      jsonb_build_object('bulkOperationId', p_bulk_operation_id)
    )
    on conflict (institution_id, dedupe_key) do update set
      deleted_count = public.admission_lead_deletion_notify_intents.deleted_count + 1,
      actor_user_id = excluded.actor_user_id,
      actor_role = excluded.actor_role,
      reason = excluded.reason,
      deleted_at = excluded.deleted_at,
      scope_id = excluded.scope_id,
      updated_at = now()
    returning id into v_notify_intent_id;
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

-- ---------------------------------------------------------------------------
-- Bulk archive RPC: one authenticated round-trip for up to 250 IDs
-- ---------------------------------------------------------------------------
create or replace function public.archive_admission_leads_bulk(
  p_lead_ids uuid[],
  p_reason_code text,
  p_reason_notes text,
  p_bulk_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
  v_payload jsonb;
  v_deleted integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_event_ids jsonb := '[]'::jsonb;
  v_code text;
begin
  if v_actor is null or not public.is_admissions_leads_writer() then
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'message', 'You do not have permission to delete leads.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  if p_bulk_operation_id is null then
    return jsonb_build_object(
      'code', 'INVALID_INPUT',
      'message', 'Bulk operation id is required.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  select array_agg(distinct x order by x)
  into v_ids
  from unnest(coalesce(p_lead_ids, '{}'::uuid[])) as x
  where x is not null;

  if v_ids is null or cardinality(v_ids) = 0 then
    return jsonb_build_object(
      'code', 'INVALID_INPUT',
      'message', 'Select at least one lead.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  if cardinality(v_ids) > 250 then
    return jsonb_build_object(
      'code', 'TOO_MANY',
      'message', 'Each bulk archive call accepts at most 250 lead IDs.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  -- Deterministic lock order to avoid deadlocks across concurrent bulk ops.
  perform 1
  from public.admission_leads l
  where l.id = any(v_ids)
    and l.institution_id = public.current_app_user_institution_id()
  order by l.id
  for update of l;

  foreach v_id in array v_ids
  loop
    v_payload := public.archive_admission_lead(
      v_id,
      p_reason_code,
      p_reason_notes,
      p_bulk_operation_id
    );
    v_code := coalesce(v_payload->>'code', 'ARCHIVE_FAILED');
    if v_code = 'ARCHIVED' then
      v_deleted := v_deleted + 1;
      if v_payload ? 'deletionEventId' then
        v_event_ids := v_event_ids || jsonb_build_array(v_payload->>'deletionEventId');
      end if;
    else
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object(
          'leadId', v_id,
          'code', v_code,
          'message', coalesce(v_payload->>'message', 'Unable to archive lead.')
        )
      );
    end if;
  end loop;

  return jsonb_build_object(
    'code', 'OK',
    'deleted', v_deleted,
    'skipped', v_skipped,
    'deletionEventIds', v_event_ids,
    'bulkOperationId', p_bulk_operation_id,
    'requested', cardinality(v_ids)
  );
end;
$$;

revoke all on function public.archive_admission_leads_bulk(uuid[], text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.archive_admission_leads_bulk(uuid[], text, text, uuid) to authenticated;

comment on function public.archive_admission_leads_bulk(uuid[], text, text, uuid) is
  'Bounded bulk soft-delete (max 250 IDs). Reuses archive_admission_lead; bulk ops emit one BULK notify intent.';
