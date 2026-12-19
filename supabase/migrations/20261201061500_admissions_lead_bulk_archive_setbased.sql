-- Corrective: set-based archive_admission_leads_bulk (replaces per-lead loop body).
-- Applied after 20261201060000. Does not edit prior migrations.
-- Preserves eligibility, audit, recovery, and one BULK notify intent.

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
  v_institution_id uuid := public.current_app_user_institution_id();
  v_ids uuid[];
  v_reason_code text;
  v_notes text;
  v_reason_label text;
  v_reason text;
  v_actor_name text;
  v_actor_role text;
  v_now timestamptz := now();
  v_cancel_outcome text;
  v_is_ops_manager boolean;
  v_has_scope_fn boolean;
  v_deleted integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_event_ids jsonb := '[]'::jsonb;
  v_notify_intent_id uuid;
  v_request_id text := 'lead-archive-bulk-' || replace(gen_random_uuid()::text, '-', '');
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

  v_reason_code := upper(btrim(coalesce(p_reason_code, '')));
  if v_reason_code = '' then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Deletion reason is required.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  if v_reason_code not in (
    'DUPLICATE', 'CREATED_BY_MISTAKE', 'INVALID_RECORD',
    'NO_LONGER_REQUIRED', 'TEST_DATA', 'OTHER'
  ) then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Deletion reason is not allowed.',
      'deleted', 0,
      'skipped', '[]'::jsonb
    );
  end if;

  v_notes := nullif(left(btrim(coalesce(p_reason_notes, '')), 500), '');
  if v_reason_code = 'OTHER' and v_notes is null then
    return jsonb_build_object(
      'code', 'INVALID_REASON',
      'message', 'Provide a note when the reason is Other.',
      'deleted', 0,
      'skipped', '[]'::jsonb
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
  v_cancel_outcome := 'Lead deleted: ' || v_reason;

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

  v_is_ops_manager := public.is_admissions_lead_ops_manager();
  v_has_scope_fn := to_regprocedure('public.operational_scope_visible(uuid)') is not null;

  create temporary table if not exists tmp_bulk_archive_leads (
    lead_id uuid primary key,
    skip_code text,
    skip_message text,
    eligible boolean not null default false
  ) on commit drop;
  truncate tmp_bulk_archive_leads;

  -- Deterministic lock order for existing institution rows.
  perform 1
  from public.admission_leads l
  where l.id = any(v_ids)
    and l.institution_id = v_institution_id
  order by l.id
  for update of l;

  insert into tmp_bulk_archive_leads (lead_id, skip_code, skip_message, eligible)
  select
    x.id,
    case
      when l.id is null then 'NOT_FOUND'
      when l.scope_id is not null
           and v_has_scope_fn
           and not public.operational_scope_visible(l.scope_id) then 'NOT_FOUND'
      when not v_is_ops_manager
           and l.assigned_to_user_id is distinct from v_actor then 'NOT_FOUND'
      when l.deleted_at is not null then 'ALREADY_ARCHIVED'
      when l.status = 'CONVERTED' or l.converted_application_id is not null then 'HAS_APPLICATION'
      else null
    end,
    case
      when l.id is null then 'Lead was not found.'
      when l.scope_id is not null
           and v_has_scope_fn
           and not public.operational_scope_visible(l.scope_id) then 'Lead was not found.'
      when not v_is_ops_manager
           and l.assigned_to_user_id is distinct from v_actor then 'Lead was not found.'
      when l.deleted_at is not null then 'Lead is already deleted.'
      when l.status = 'CONVERTED' or l.converted_application_id is not null then
        'This lead has an active application and cannot be deleted from the Lead List.'
      else null
    end,
    (
      l.id is not null
      and l.deleted_at is null
      and l.status is distinct from 'CONVERTED'
      and l.converted_application_id is null
      and (v_is_ops_manager or l.assigned_to_user_id is not distinct from v_actor)
      and (
        l.scope_id is null
        or not v_has_scope_fn
        or public.operational_scope_visible(l.scope_id)
      )
    )
  from unnest(v_ids) as x(id)
  left join public.admission_leads l
    on l.id = x.id
   and l.institution_id = v_institution_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'leadId', t.lead_id,
      'code', t.skip_code,
      'message', t.skip_message
    )
    order by t.lead_id
  ), '[]'::jsonb)
  into v_skipped
  from tmp_bulk_archive_leads t
  where not t.eligible;

  with eligible as (
    select l.*
    from public.admission_leads l
    join tmp_bulk_archive_leads t on t.lead_id = l.id
    where t.eligible
      and l.institution_id = v_institution_id
  ),
  inserted_events as (
    insert into public.admission_lead_deletion_events (
      institution_id, lead_id, lead_number, display_name, mobile, email, source, vendor_label,
      status_before, assigned_to_user_id, assigned_to_name, created_by_user_id, created_by_name,
      scope_id, snapshot, deleted_by, deleted_by_name, deleted_by_role, deleted_at, deletion_reason,
      bulk_operation_id, recovery_status
    )
    select
      v_institution_id,
      e.id,
      e.lead_number,
      case
        when btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')) = ''
          then e.lead_number
        else btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, ''))
      end,
      e.mobile,
      e.email,
      e.source,
      nullif(btrim(coalesce(e.external_provider, e.source, '')), ''),
      e.status,
      e.assigned_to_user_id,
      assignee.full_name,
      e.created_by,
      coalesce(creator.full_name, creator.email),
      e.scope_id,
      to_jsonb(e) || jsonb_build_object(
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
    from eligible e
    left join public.users assignee on assignee.id = e.assigned_to_user_id
    left join public.users creator on creator.id = e.created_by
    returning id, lead_id
  ),
  upsert_deleted as (
    insert into public.admission_deleted_leads (
      institution_id, lead_id, lead_number, display_name, mobile, email, source, status_before,
      assigned_to_user_id, assigned_to_name, programme_id, admission_program_offering_id, snapshot,
      deleted_by, deleted_by_name, deleted_at, deletion_reason, deleted_by_role, bulk_operation_id,
      created_by_user_id, created_by_name, vendor_label, scope_id, latest_deletion_event_id
    )
    select
      v_institution_id,
      e.id,
      e.lead_number,
      case
        when btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')) = ''
          then e.lead_number
        else btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, ''))
      end,
      e.mobile,
      e.email,
      e.source,
      e.status,
      e.assigned_to_user_id,
      assignee.full_name,
      e.programme_id,
      e.admission_program_offering_id,
      to_jsonb(e) || jsonb_build_object(
        'deletion_reason', v_reason,
        'deletion_reason_code', v_reason_code
      ),
      v_actor,
      v_actor_name,
      v_now,
      v_reason,
      v_actor_role,
      p_bulk_operation_id,
      e.created_by,
      coalesce(creator.full_name, creator.email),
      nullif(btrim(coalesce(e.external_provider, e.source, '')), ''),
      e.scope_id,
      ie.id
    from eligible e
    join inserted_events ie on ie.lead_id = e.id
    left join public.users assignee on assignee.id = e.assigned_to_user_id
    left join public.users creator on creator.id = e.created_by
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
      latest_deletion_event_id = excluded.latest_deletion_event_id
    returning lead_id
  ),
  soft_delete as (
    update public.admission_leads l
    set
      status = case
        when l.status = 'CLOSED'
          or l.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED', 'NOT_INTERESTED')
          then l.status
        else 'CLOSED'
      end,
      deleted_at = v_now,
      deleted_by = v_actor,
      deletion_reason = v_reason,
      next_follow_up_at = null,
      updated_by = v_actor
    from eligible e
    where l.id = e.id
      and l.institution_id = v_institution_id
      and l.deleted_at is null
    returning l.id
  ),
  cancel_followups as (
    update public.admission_lead_followups f
    set
      status = 'CANCELLED',
      cancelled_at = v_now,
      cancelled_by = v_actor,
      updated_by = v_actor,
      updated_at = v_now,
      outcome = v_cancel_outcome
    from eligible e
    where f.institution_id = v_institution_id
      and f.lead_id = e.id
      and f.status = 'OPEN'
    returning f.id
  ),
  cancel_tasks as (
    update public.admission_crm_tasks t
    set
      status = 'CANCELLED',
      updated_by = v_actor,
      updated_at = v_now
    from eligible e
    where t.institution_id = v_institution_id
      and t.lead_id = e.id
      and t.status in ('OPEN', 'IN_PROGRESS')
    returning t.id
  ),
  audit_rows as (
    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason, request_id, metadata
    )
    select
      v_institution_id,
      v_actor,
      coalesce(v_actor_role, 'ADMISSIONS_STAFF'),
      'LEAD_DELETED',
      'ADMISSION_LEAD',
      e.id,
      to_jsonb(e),
      jsonb_build_object(
        'deleted_at', v_now,
        'status', case
          when e.status = 'CLOSED'
            or e.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED', 'NOT_INTERESTED')
            then e.status
          else 'CLOSED'
        end,
        'deletion_reason', v_reason,
        'deletion_reason_code', v_reason_code,
        'deletion_event_id', ie.id,
        'bulk_operation_id', p_bulk_operation_id,
        'archived', true
      ),
      v_reason,
      v_request_id,
      jsonb_build_object(
        'module', 'ADMISSIONS',
        'via', 'archive_admission_leads_bulk',
        'deletion_event_id', ie.id
      )
    from eligible e
    join inserted_events ie on ie.lead_id = e.id
    returning entity_id
  )
  select
    (select count(*)::int from soft_delete),
    coalesce(
      (
        select jsonb_agg(ie.id::text order by ie.lead_id)
        from inserted_events ie
      ),
      '[]'::jsonb
    )
  into v_deleted, v_event_ids;

  if v_deleted > 0 then
    insert into public.admission_lead_deletion_notify_intents (
      institution_id, scope_id, kind, bulk_operation_id, actor_user_id, actor_role, reason,
      deleted_at, deleted_count, dedupe_key, payload
    )
    values (
      v_institution_id,
      (
        select l.scope_id
        from public.admission_leads l
        join tmp_bulk_archive_leads t on t.lead_id = l.id
        where t.eligible
        limit 1
      ),
      'BULK',
      p_bulk_operation_id,
      v_actor,
      v_actor_role,
      v_reason,
      v_now,
      v_deleted,
      'lead-deleted-bulk:' || p_bulk_operation_id::text,
      jsonb_build_object('bulkOperationId', p_bulk_operation_id)
    )
    on conflict (institution_id, dedupe_key) do update set
      deleted_count = public.admission_lead_deletion_notify_intents.deleted_count + excluded.deleted_count,
      actor_user_id = excluded.actor_user_id,
      actor_role = excluded.actor_role,
      reason = excluded.reason,
      deleted_at = excluded.deleted_at,
      scope_id = coalesce(excluded.scope_id, public.admission_lead_deletion_notify_intents.scope_id),
      updated_at = now()
    returning id into v_notify_intent_id;
  end if;

  return jsonb_build_object(
    'code', 'OK',
    'deleted', v_deleted,
    'skipped', v_skipped,
    'deletionEventIds', v_event_ids,
    'bulkOperationId', p_bulk_operation_id,
    'requested', cardinality(v_ids),
    'notifyIntentId', v_notify_intent_id
  );
end;
$$;

revoke all on function public.archive_admission_leads_bulk(uuid[], text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.archive_admission_leads_bulk(uuid[], text, text, uuid) to authenticated;

comment on function public.archive_admission_leads_bulk(uuid[], text, text, uuid) is
  'Set-based bounded bulk soft-delete (max 250 IDs). One auth check; set inserts/updates; one BULK notify intent.';
