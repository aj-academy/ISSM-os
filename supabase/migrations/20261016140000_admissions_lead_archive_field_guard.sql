-- Protect admission_leads archive-state columns from direct PostgREST / authenticated
-- client mutation. Soft-delete and restore must use SECURITY DEFINER workflows.
-- Mirrors admissions_p0_p1_stabilization client-write guards.

-- ---------------------------------------------------------------------------
-- Guard: authenticated/anon cannot change archive fields (or insert them set).
-- SECURITY DEFINER RPCs and service_role bypass (current_user is not authenticated).
-- ---------------------------------------------------------------------------
create or replace function public.admission_leads_guard_archive_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.deleted_at is not null
       or new.deleted_by is not null
       or new.deletion_reason is not null then
      raise exception
        'ADMISSIONS_FORBIDDEN: lead archive state can only change through the controlled archive workflow'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.deleted_at is distinct from old.deleted_at
     or new.deleted_by is distinct from old.deleted_by
     or new.deletion_reason is distinct from old.deletion_reason then
    raise exception
      'ADMISSIONS_FORBIDDEN: lead archive state can only change through the controlled archive/restore workflow'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists admission_leads_guard_archive_fields on public.admission_leads;
create trigger admission_leads_guard_archive_fields
before insert or update on public.admission_leads
for each row execute function public.admission_leads_guard_archive_fields();

revoke all on function public.admission_leads_guard_archive_fields() from public, anon, authenticated;

comment on function public.admission_leads_guard_archive_fields() is
  'Blocks direct authenticated/anon mutation of deleted_at / deleted_by / deletion_reason. Canonical archive_admission_lead and restore_admission_deleted_lead are SECURITY DEFINER.';

-- ---------------------------------------------------------------------------
-- Canonical archive RPC (SECURITY DEFINER) — ownership + application guards.
-- ---------------------------------------------------------------------------
create or replace function public.archive_admission_lead(
  p_lead_id uuid,
  p_deletion_reason text default null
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
  v_display_name text;
  v_assignee_name text;
  v_now timestamptz := now();
  v_next_status text;
  v_cancel_outcome text;
  v_reason text := nullif(btrim(coalesce(p_deletion_reason, '')), '');
begin
  if v_actor is null or not public.is_admissions_leads_writer() then
    return jsonb_build_object(
      'code', 'NOT_AUTHORIZED',
      'message', 'You do not have permission to archive leads.'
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
    return jsonb_build_object('code', 'ALREADY_ARCHIVED', 'message', 'Lead is already archived.');
  end if;

  if v_lead.status = 'CONVERTED' or v_lead.converted_application_id is not null then
    return jsonb_build_object(
      'code', 'HAS_APPLICATION',
      'message', 'This lead has an active application and cannot be archived from the Lead List.'
    );
  end if;

  -- Counsellors: own assigned leads only. Lead-ops managers / module admins: institution.
  if not public.is_admissions_lead_ops_manager()
     and v_lead.assigned_to_user_id is distinct from v_actor then
    return jsonb_build_object(
      'code', 'FORBIDDEN',
      'message', 'You can only archive leads assigned to you.'
    );
  end if;

  select coalesce(u.full_name, u.email) into v_actor_name
  from public.users u
  where u.id = v_actor;

  select u.full_name into v_assignee_name
  from public.users u
  where u.id = v_lead.assigned_to_user_id;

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
    when v_reason is not null then 'Lead archived: ' || v_reason
    else 'Lead archived from Command Desk.'
  end;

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
    deletion_reason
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
    v_reason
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
    deletion_reason = excluded.deletion_reason;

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
    return jsonb_build_object('code', 'ALREADY_ARCHIVED', 'message', 'Lead is already archived.');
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

  return jsonb_build_object(
    'code', 'ARCHIVED',
    'leadId', v_lead.id,
    'status', v_next_status,
    'deletedAt', v_now,
    'deletionReason', v_reason
  );
end;
$$;

revoke all on function public.archive_admission_lead(uuid, text) from public, anon, authenticated;
grant execute on function public.archive_admission_lead(uuid, text) to authenticated;

comment on function public.archive_admission_lead(uuid, text) is
  'Canonical soft-archive for Admissions leads. Enforces writer + own-lead (counsellor) or lead-ops (manager/admin) scope. Blocks application-linked leads. Cancels open CRM work. Direct deleted_at updates remain forbidden to authenticated clients.';
