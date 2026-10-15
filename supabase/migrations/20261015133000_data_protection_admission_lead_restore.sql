-- Data Protection foundation: restore a soft-deleted Admissions lead.
-- Does not replace public.is_global_super_admin(). Legacy SUPER_ADMIN stays
-- outside this feature. Does not purge rows or change retention rules.

-- ---------------------------------------------------------------------------
-- Canonical platform role. GLOBAL_SUPER_ADMIN only.
-- ---------------------------------------------------------------------------
create or replace function public.is_canonical_global_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = auth.uid()
      and ur.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and r.code = 'GLOBAL_SUPER_ADMIN'
  );
$$;

revoke all on function public.is_canonical_global_super_admin() from public, anon, authenticated;
grant execute on function public.is_canonical_global_super_admin() to authenticated;

comment on function public.is_canonical_global_super_admin() is
  'True only for an active GLOBAL_SUPER_ADMIN. Does not include legacy SUPER_ADMIN.';

-- ---------------------------------------------------------------------------
-- Keep CRM automation from replaying when a restore changes lead status.
-- ---------------------------------------------------------------------------
create or replace function public.admission_leads_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('issm.suppress_lead_domain_events', true), '') = 'on' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_CREATED', 'ADMISSION_LEAD', new.id,
      'LEAD_CREATED:' || new.id::text,
      jsonb_build_object(
        'lead_id', new.id,
        'source', new.source,
        'external_provider', new.external_provider,
        'programme_id', new.programme_id,
        'admission_program_offering_id', new.admission_program_offering_id
      )
    );
    if new.assigned_to_user_id is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'LEAD_ASSIGNED', 'ADMISSION_LEAD', new.id,
        'LEAD_ASSIGNED:' || new.id::text || ':' || new.assigned_to_user_id::text
          || ':' || txid_current()::text,
        jsonb_build_object(
          'lead_id', new.id,
          'previous_owner_user_id', null,
          'new_owner_user_id', new.assigned_to_user_id
        )
      );
    end if;
    return null;
  end if;

  if new.assigned_to_user_id is not null
     and new.assigned_to_user_id is distinct from old.assigned_to_user_id then
    perform public.admissions_emit_domain_event(
      new.institution_id,
      case when old.assigned_to_user_id is null then 'LEAD_ASSIGNED' else 'LEAD_REASSIGNED' end,
      'ADMISSION_LEAD', new.id,
      case when old.assigned_to_user_id is null then 'LEAD_ASSIGNED:' else 'LEAD_REASSIGNED:' end
        || new.id::text || ':' || new.assigned_to_user_id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'lead_id', new.id,
        'previous_owner_user_id', old.assigned_to_user_id,
        'new_owner_user_id', new.assigned_to_user_id
      )
    );
  end if;

  if new.status = 'QUALIFIED' and old.status is distinct from 'QUALIFIED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_QUALIFIED', 'ADMISSION_LEAD', new.id,
      'LEAD_QUALIFIED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object('lead_id', new.id, 'previous_status', old.status)
    );
  end if;

  if new.status = 'CONVERTED' and old.status is distinct from 'CONVERTED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_CONVERTED', 'ADMISSION_LEAD', new.id,
      'LEAD_CONVERTED:' || new.id::text,
      jsonb_build_object(
        'lead_id', new.id,
        'converted_applicant_id', new.converted_applicant_id,
        'converted_application_id', new.converted_application_id
      )
    );
  end if;

  return null;
end;
$$;

revoke all on function public.admission_leads_emit_domain_events() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal helpers. Not granted to client roles.
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_write_lead_audit(
  p_institution_id uuid,
  p_lead_id uuid,
  p_action text,
  p_result text,
  p_request_id text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_institution_id is null or auth.uid() is null then
    return;
  end if;
  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_json,
    reason,
    request_id,
    metadata
  ) values (
    p_institution_id,
    auth.uid(),
    'GLOBAL_SUPER_ADMIN',
    p_action,
    'ADMISSION_LEAD',
    p_lead_id,
    jsonb_build_object('result', p_result),
    nullif(btrim(coalesce(p_reason, '')), ''),
    p_request_id,
    jsonb_build_object('module', 'DATA_PROTECTION')
  );
end;
$$;

revoke all on function public.data_protection_write_lead_audit(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;

create or replace function public.data_protection_lead_restore_code(p_lead_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_before text;
begin
  select * into v_lead
  from public.admission_leads
  where id = p_lead_id;
  if not found then
    return 'NOT_FOUND';
  end if;

  if v_lead.deleted_at is null then
    return 'ALREADY_RESTORED';
  end if;

  select a.status_before into v_before
  from public.admission_deleted_leads a
  where a.lead_id = p_lead_id;

  if v_lead.status = 'CONVERTED'
     or v_lead.converted_application_id is not null
     or v_lead.converted_applicant_id is not null
     or v_before = 'CONVERTED' then
    return 'DEPENDENCY_CONFLICT';
  end if;

  if exists (
    select 1
    from public.admission_leads other
    where other.institution_id = v_lead.institution_id
      and other.id <> v_lead.id
      and other.deleted_at is null
      and (
        (
          nullif(v_lead.mobile_normalized, '') is not null
          and other.mobile_normalized = v_lead.mobile_normalized
        )
        or (
          v_lead.email_normalized is not null
          and other.email_normalized = v_lead.email_normalized
        )
        or (
          v_lead.external_provider is not null
          and v_lead.external_lead_id is not null
          and other.external_provider is not distinct from v_lead.external_provider
          and other.external_lead_id is not distinct from v_lead.external_lead_id
        )
      )
  ) then
    return 'DUPLICATE_CONFLICT';
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_lead_restore_code(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Preview
-- ---------------------------------------------------------------------------
create or replace function public.preview_admission_lead_restore(p_lead_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text;
  v_lead public.admission_leads%rowtype;
  v_archive public.admission_deleted_leads%rowtype;
  v_institution_name text;
  v_followups integer := 0;
  v_calls integer := 0;
  v_events integer := 0;
  v_jobs integer := 0;
  v_reminders integer := 0;
  v_audit jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
  v_outcome text;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'campusSupported', false
    );
  end if;

  if p_lead_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'campusSupported', false);
  end if;

  v_code := public.data_protection_lead_restore_code(p_lead_id);

  select * into v_lead from public.admission_leads where id = p_lead_id;
  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'leadId', p_lead_id, 'campusSupported', false);
  end if;

  select * into v_archive from public.admission_deleted_leads where lead_id = p_lead_id;
  select i.name into v_institution_name
  from public.institutions i
  where i.id = v_lead.institution_id;

  select count(*) into v_followups
  from public.admission_lead_followups f
  where f.lead_id = p_lead_id;
  select count(*) into v_calls
  from public.admission_lead_calls c
  where c.lead_id = p_lead_id;
  select count(*) into v_events
  from public.admission_lead_crm_events e
  where e.lead_id = p_lead_id;
  select count(*) into v_jobs
  from public.admission_communication_jobs j
  where j.lead_id = p_lead_id;
  select count(*) into v_reminders
  from public.admission_communication_reminders r
  where r.lead_id = p_lead_id;

  select coalesce(jsonb_agg(row_to_json(h)::jsonb), '[]'::jsonb)
  into v_audit
  from (
    select
      al.created_at as at,
      al.action,
      al.after_json ->> 'result' as result,
      al.actor_role as role,
      al.reason,
      al.request_id as "requestId"
    from public.audit_logs al
    where al.entity_type = 'ADMISSION_LEAD'
      and al.entity_id = p_lead_id
      and al.action in ('LEAD_DELETED', 'LEAD_RESTORED', 'LEAD_RESTORE_REJECTED')
    order by al.created_at desc
    limit 20
  ) h;

  if v_code = 'DUPLICATE_CONFLICT' then
    v_warnings := jsonb_build_array(
      'Another active lead in this institution uses the same mobile, email, or external reference.'
    );
    v_outcome := 'Restore is blocked until the duplicate is resolved. No message will be sent.';
  elsif v_code = 'DEPENDENCY_CONFLICT' then
    v_warnings := jsonb_build_array(
      'This lead is already tied to an application or applicant. Use the admissions workflow instead of restore.'
    );
    v_outcome := 'Restore is blocked. No application, student, or message will be created.';
  elsif v_code = 'ALREADY_RESTORED' then
    v_outcome := 'This lead is already active. Repeating restore will not create another lead.';
  elsif v_code = 'ELIGIBLE' then
    v_outcome := 'The original lead will return to the active CRM. History stays. No message, application, or student will be created.';
  else
    v_outcome := 'This lead cannot be restored.';
  end if;

  return jsonb_build_object(
    'code', v_code,
    'leadId', v_lead.id,
    'leadNumber', v_lead.lead_number,
    'displayName', coalesce(v_archive.display_name, btrim(v_lead.first_name || ' ' || v_lead.last_name)),
    'institutionId', v_lead.institution_id,
    'institutionName', v_institution_name,
    'campusSupported', false,
    'source', coalesce(v_lead.source, v_archive.source),
    'deletedAt', coalesce(v_lead.deleted_at, v_archive.deleted_at),
    'deletedByName', v_archive.deleted_by_name,
    'deletionReason', null,
    'dependencies', jsonb_build_object(
      'followups', v_followups,
      'calls', v_calls,
      'activityEvents', v_events,
      'communicationJobs', v_jobs,
      'reminders', v_reminders
    ),
    'warnings', v_warnings,
    'expectedOutcome', v_outcome,
    'audit', v_audit
  );
end;
$$;

revoke all on function public.preview_admission_lead_restore(uuid) from public, anon, authenticated;
grant execute on function public.preview_admission_lead_restore(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Trash list and summary. Institution filter is a view filter, not a role grant.
-- CRM leads do not store campus_id, so there is no campus argument.
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_deleted_leads(
  p_search text default null,
  p_institution_id uuid default null,
  p_deleted_by uuid default null,
  p_deleted_from date default null,
  p_deleted_to date default null,
  p_status text default 'ALL',
  p_sort text default 'deleted_desc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_sort text := coalesce(nullif(btrim(p_sort), ''), 'deleted_desc');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_institutions jsonb;
  v_deleted_by jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in ('ALL', 'ELIGIBLE', 'ALREADY_RESTORED', 'CONFLICT') then
    v_status := 'ALL';
  end if;
  if v_sort not in ('deleted_desc', 'deleted_asc', 'reference') then
    v_sort := 'deleted_desc';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with classified as (
    select
      a.id as archive_id,
      a.lead_id,
      a.lead_number,
      a.display_name,
      a.source as archive_source,
      a.deleted_at as archive_deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      l.source as live_source,
      l.deleted_at as live_deleted_at,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
  )
  select jsonb_build_object(
    'totalDeleted', count(*) filter (where restore_code is distinct from 'ALREADY_RESTORED'),
    'eligible', count(*) filter (where restore_code = 'ELIGIBLE'),
    'recentlyDeleted', count(*) filter (
      where restore_code is distinct from 'ALREADY_RESTORED'
        and archive_deleted_at >= now() - interval '7 days'
    ),
    'restored', count(*) filter (where restore_code = 'ALREADY_RESTORED'),
    'conflicts', count(*) filter (
      where restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
    )
  )
  into v_summary
  from classified;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
  into v_institutions
  from (
    select distinct i.id, i.name
    from public.admission_deleted_leads a
    join public.institutions i on i.id = a.institution_id
  ) institutions;

  select coalesce(
    jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name),
    '[]'::jsonb
  )
  into v_deleted_by
  from (
    select distinct a.deleted_by as id, coalesce(a.deleted_by_name, 'Unknown') as name
    from public.admission_deleted_leads a
    where a.deleted_by is not null
  ) actors;

  with classified as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where (p_institution_id is null or a.institution_id = p_institution_id)
      and (p_deleted_by is null or a.deleted_by = p_deleted_by)
      and (p_deleted_from is null or a.deleted_at >= p_deleted_from::timestamptz)
      and (p_deleted_to is null or a.deleted_at < (p_deleted_to::timestamptz + interval '1 day'))
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  ),
  filtered as (
    select *
    from classified
    where (v_status = 'ALL' and restore_code is distinct from 'ALREADY_RESTORED')
      or (v_status = 'ELIGIBLE' and restore_code = 'ELIGIBLE')
      or (v_status = 'ALREADY_RESTORED' and restore_code = 'ALREADY_RESTORED')
      or (
        v_status = 'CONFLICT'
        and restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
      )
  )
  select count(*) into v_total from filtered;

  with classified as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by,
      a.deleted_by_name,
      a.institution_id,
      i.name as institution_name,
      public.data_protection_lead_restore_code(a.lead_id) as restore_code
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    join public.institutions i on i.id = a.institution_id
    where (p_institution_id is null or a.institution_id = p_institution_id)
      and (p_deleted_by is null or a.deleted_by = p_deleted_by)
      and (p_deleted_from is null or a.deleted_at >= p_deleted_from::timestamptz)
      and (p_deleted_to is null or a.deleted_at < (p_deleted_to::timestamptz + interval '1 day'))
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  ),
  filtered as (
    select *
    from classified
    where (v_status = 'ALL' and restore_code is distinct from 'ALREADY_RESTORED')
      or (v_status = 'ELIGIBLE' and restore_code = 'ELIGIBLE')
      or (v_status = 'ALREADY_RESTORED' and restore_code = 'ALREADY_RESTORED')
      or (
        v_status = 'CONFLICT'
        and restore_code in ('DEPENDENCY_CONFLICT', 'DUPLICATE_CONFLICT', 'NOT_FOUND')
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        source,
        deleted_at as "deletedAt",
        deleted_by as "deletedBy",
        deleted_by_name as "deletedByName",
        institution_id as "institutionId",
        institution_name as "institutionName",
        restore_code as "code",
        false as "campusSupported",
        row_number() over (
          order by
            case when v_sort = 'deleted_asc' then deleted_at end asc,
            case when v_sort = 'deleted_desc' then deleted_at end desc,
            case when v_sort = 'reference' then lead_number end asc,
            lead_id asc
        ) as ord
      from filtered
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'summary', v_summary,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutions', v_institutions,
    'deletedBy', v_deleted_by,
    'campusSupported', false
  );
end;
$$;

revoke all on function public.list_data_protection_deleted_leads(text, uuid, uuid, date, date, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_data_protection_deleted_leads(text, uuid, uuid, date, date, text, text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Restore the original lead row. Archive and audit rows stay.
-- ---------------------------------------------------------------------------
create or replace function public.restore_admission_deleted_lead(
  p_lead_id uuid,
  p_confirm_lead_number text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_archive public.admission_deleted_leads%rowtype;
  v_code text;
  v_next_status text;
  v_request_id text;
  v_actor_institution uuid;
  v_lock_key bigint;
begin
  select u.institution_id into v_actor_institution
  from public.users u
  where u.id = auth.uid();

  if p_request_id is not null and p_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_request_id := p_request_id;
  else
    v_request_id := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    if v_actor_institution is not null then
      perform public.data_protection_write_lead_audit(
        v_actor_institution,
        p_lead_id,
        'LEAD_RESTORE_REJECTED',
        'NOT_AUTHORIZED',
        v_request_id,
        'Canonical Global Super Admin is required.'
      );
    end if;
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'requestId', v_request_id
    );
  end if;

  if p_lead_id is null then
    perform public.data_protection_write_lead_audit(
      v_actor_institution,
      null,
      'LEAD_RESTORE_REJECTED',
      'NOT_FOUND',
      v_request_id,
      'Lead was not found.'
    );
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_request_id);
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
  for update;

  if not found then
    perform public.data_protection_write_lead_audit(
      v_actor_institution,
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'NOT_FOUND',
      v_request_id,
      'Lead was not found.'
    );
    return jsonb_build_object('code', 'NOT_FOUND', 'leadId', p_lead_id, 'requestId', v_request_id);
  end if;

  if exists (
    select 1
    from public.audit_logs al
    where al.request_id = v_request_id
      and al.entity_id = p_lead_id
      and al.action = 'LEAD_RESTORED'
  ) then
    return jsonb_build_object(
      'code', 'ALREADY_RESTORED',
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id,
      'idempotent', true
    );
  end if;

  if btrim(coalesce(p_confirm_lead_number, '')) is distinct from v_lead.lead_number then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      'RESTORE_FAILED',
      v_request_id,
      'Confirmation did not match the lead reference.'
    );
    return jsonb_build_object(
      'code', 'RESTORE_FAILED',
      'leadId', v_lead.id,
      'requestId', v_request_id,
      'message', 'Type the lead reference exactly to confirm restore.'
    );
  end if;

  v_lock_key := hashtext(
    v_lead.institution_id::text || ':' || coalesce(nullif(v_lead.mobile_normalized, ''), v_lead.id::text)
  )::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  v_code := public.data_protection_lead_restore_code(p_lead_id);
  if v_code is distinct from 'ELIGIBLE' then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      v_code,
      v_request_id,
      'Restore was not applied.'
    );
    return jsonb_build_object(
      'code', v_code,
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id
    );
  end if;

  select * into v_archive
  from public.admission_deleted_leads
  where lead_id = p_lead_id;

  v_next_status := v_lead.status;
  if v_archive.status_before in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED', 'NOT_INTERESTED', 'CLOSED') then
    v_next_status := v_archive.status_before;
  end if;

  perform set_config('issm.suppress_lead_domain_events', 'on', true);

  if v_next_status is distinct from v_lead.status then
    update public.admission_leads
    set
      deleted_at = null,
      deleted_by = null,
      status = v_next_status,
      updated_by = auth.uid()
    where id = p_lead_id
      and deleted_at is not null;
  else
    update public.admission_leads
    set
      deleted_at = null,
      deleted_by = null,
      updated_by = auth.uid()
    where id = p_lead_id
      and deleted_at is not null;
  end if;

  if not found then
    perform public.data_protection_write_lead_audit(
      v_lead.institution_id,
      v_lead.id,
      'LEAD_RESTORE_REJECTED',
      'ALREADY_RESTORED',
      v_request_id,
      'Lead was already active.'
    );
    return jsonb_build_object(
      'code', 'ALREADY_RESTORED',
      'leadId', v_lead.id,
      'leadNumber', v_lead.lead_number,
      'institutionId', v_lead.institution_id,
      'requestId', v_request_id
    );
  end if;

  perform public.data_protection_write_lead_audit(
    v_lead.institution_id,
    v_lead.id,
    'LEAD_RESTORED',
    'RESTORED',
    v_request_id,
    'Soft-deleted lead returned to the active CRM.'
  );

  return jsonb_build_object(
    'code', 'RESTORED',
    'leadId', v_lead.id,
    'leadNumber', v_lead.lead_number,
    'institutionId', v_lead.institution_id,
    'requestId', v_request_id,
    'idempotent', false
  );
exception
  when unique_violation then
    perform public.data_protection_write_lead_audit(
      coalesce(v_lead.institution_id, v_actor_institution),
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'DUPLICATE_CONFLICT',
      v_request_id,
      'A uniqueness rule blocked restore.'
    );
    return jsonb_build_object(
      'code', 'DUPLICATE_CONFLICT',
      'leadId', p_lead_id,
      'requestId', v_request_id
    );
  when others then
    perform public.data_protection_write_lead_audit(
      coalesce(v_lead.institution_id, v_actor_institution),
      p_lead_id,
      'LEAD_RESTORE_REJECTED',
      'RESTORE_FAILED',
      v_request_id,
      'Restore failed a database rule.'
    );
    return jsonb_build_object(
      'code', 'RESTORE_FAILED',
      'leadId', p_lead_id,
      'requestId', v_request_id,
      'message', 'The lead could not be restored.'
    );
end;
$$;

revoke all on function public.restore_admission_deleted_lead(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.restore_admission_deleted_lead(uuid, text, text) to authenticated;

comment on function public.restore_admission_deleted_lead(uuid, text, text) is
  'Clears soft-delete on the original admission lead for GLOBAL_SUPER_ADMIN. Does not create applications, students, or messages.';
