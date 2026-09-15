-- ISSM College OS
-- Placement Phase 2 hardening: atomic drive lifecycle + audit
-- Additive only. Does not modify Phase 1 or Phase 2 Drive Master migrations.

create or replace function public.placement_drive_write_required_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    'SUPER_ADMIN',
    p_action,
    'PLACEMENT_DRIVE',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.placement_drive_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.placement_drive_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Internal Placement Drive audit insert. Failure rolls back the caller transaction. EXECUTE revoked from authenticated.';

create or replace function public.transition_placement_drive(
  p_id uuid,
  p_expected_status text,
  p_next_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_company public.placement_companies%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_action text;
  v_reason text;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_DRIVE_FORBIDDEN';
  end if;
  if not public.is_super_admin() then
    raise exception 'PLACEMENT_DRIVE_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_DRIVE_FORBIDDEN';
  end if;
  if p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_DRIVE_VALIDATION';
  end if;

  if not (
    (p_expected_status = 'DRAFT' and p_next_status in ('OPEN', 'CANCELLED'))
    or (p_expected_status = 'OPEN' and p_next_status in ('REGISTRATION_CLOSED', 'CANCELLED'))
    or (p_expected_status = 'REGISTRATION_CLOSED' and p_next_status in ('IN_PROGRESS', 'CANCELLED'))
    or (p_expected_status = 'IN_PROGRESS' and p_next_status in ('COMPLETED', 'CANCELLED'))
  ) then
    raise exception 'PLACEMENT_DRIVE_VALIDATION';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if p_next_status = 'CANCELLED' then
    if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_DRIVE_NOT_FOUND';
  end if;
  if v_drive.status <> p_expected_status then
    raise exception 'PLACEMENT_DRIVE_CONFLICT';
  end if;

  if p_next_status = 'OPEN' then
    if v_drive.registration_opens_at is null
       or v_drive.registration_deadline is null
       or v_drive.drive_start_at is null then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if not (v_drive.registration_deadline > v_drive.registration_opens_at) then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if not (v_drive.drive_start_at >= v_drive.registration_deadline) then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if v_drive.drive_end_at is not null and not (v_drive.drive_end_at >= v_drive.drive_start_at) then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if not (v_drive.registration_deadline > now()) then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if v_drive.ctc_min is not null and v_drive.ctc_max is not null and v_drive.ctc_max < v_drive.ctc_min then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if length(btrim(v_drive.title)) = 0
       or length(btrim(v_drive.job_role)) = 0
       or length(btrim(v_drive.employment_type)) = 0
       or length(btrim(v_drive.work_mode)) = 0
       or length(btrim(v_drive.job_location)) = 0 then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;

    select * into v_company
    from public.placement_companies
    where id = v_drive.company_id
      and institution_id = v_inst;
    if not found then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
    if v_company.status <> 'ACTIVE' then
      raise exception 'PLACEMENT_DRIVE_VALIDATION';
    end if;
  end if;

  v_before := jsonb_build_object(
    'drive_code', v_drive.drive_code,
    'title', v_drive.title,
    'company_id', v_drive.company_id,
    'status', v_drive.status,
    'job_role', v_drive.job_role,
    'registration_deadline', v_drive.registration_deadline,
    'drive_start_at', v_drive.drive_start_at
  );

  if p_next_status = 'CANCELLED' then
    update public.placement_drives
       set status = p_next_status,
           cancellation_reason = v_reason,
           cancelled_at = now(),
           cancelled_by = auth.uid(),
           updated_by = auth.uid()
     where id = p_id
       and status = p_expected_status
       and institution_id = v_inst
    returning * into v_drive;
  else
    update public.placement_drives
       set status = p_next_status,
           updated_by = auth.uid()
     where id = p_id
       and status = p_expected_status
       and institution_id = v_inst
    returning * into v_drive;
  end if;

  if not found then
    raise exception 'PLACEMENT_DRIVE_CONFLICT';
  end if;

  v_after := jsonb_build_object(
    'drive_code', v_drive.drive_code,
    'title', v_drive.title,
    'company_id', v_drive.company_id,
    'status', v_drive.status,
    'job_role', v_drive.job_role,
    'registration_deadline', v_drive.registration_deadline,
    'drive_start_at', v_drive.drive_start_at
  );

  v_action := case p_next_status
    when 'OPEN' then 'PLACEMENT_DRIVE_OPENED'
    when 'REGISTRATION_CLOSED' then 'PLACEMENT_DRIVE_REGISTRATION_CLOSED'
    when 'IN_PROGRESS' then 'PLACEMENT_DRIVE_STARTED'
    when 'COMPLETED' then 'PLACEMENT_DRIVE_COMPLETED'
    when 'CANCELLED' then 'PLACEMENT_DRIVE_CANCELLED'
    else null
  end;
  if v_action is null then
    raise exception 'PLACEMENT_DRIVE_VALIDATION';
  end if;

  perform public.placement_drive_write_required_audit(
    v_action,
    v_drive.id,
    v_before,
    v_after,
    case when p_next_status = 'CANCELLED' then v_reason else null end
  );

  return jsonb_build_object(
    'id', v_drive.id,
    'drive_code', v_drive.drive_code,
    'title', v_drive.title,
    'company_id', v_drive.company_id,
    'status', v_drive.status,
    'job_role', v_drive.job_role,
    'registration_deadline', v_drive.registration_deadline,
    'drive_start_at', v_drive.drive_start_at
  );
end;
$$;

revoke all on function public.transition_placement_drive(uuid, text, text, text) from public, anon;
grant execute on function public.transition_placement_drive(uuid, text, text, text) to authenticated;

comment on function public.transition_placement_drive(uuid, text, text, text) is
  'SECURITY DEFINER. Super Admin only. One transaction: expected-status drive transition + audit_logs insert. Actor and institution come from auth.uid(), not arguments. Audit failure rolls back the transition.';
