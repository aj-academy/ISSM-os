-- Placement restricted audience opening and staff participation.
-- Additive. Does not edit applied migrations.
-- Does not create eligibility rules, generations, snapshots, profiles, or auth users.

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
  v_rule_version integer;
  v_has_audience boolean;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_DRIVE_FORBIDDEN';
  end if;
  if not (public.is_super_admin() or public.is_placement_operator()) then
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

    if v_drive.application_audience is distinct from 'OPEN' then
      select max(r.rule_version) into v_rule_version
      from public.placement_eligibility_rules r
      where r.drive_id = v_drive.id
        and r.institution_id = v_inst;
      v_has_audience := exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = v_drive.id
          and s.institution_id = v_inst
          and s.eligible = true
          and v_rule_version is not null
          and s.rule_version = v_rule_version
      ) or exists (
        select 1
        from public.placement_candidate_inclusions i
        where i.drive_id = v_drive.id
          and i.institution_id = v_inst
      );
      if not v_has_audience then
        raise exception 'PLACEMENT_DRIVE_ELIGIBILITY_EMPTY';
      end if;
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

comment on function public.transition_placement_drive(uuid, text, text, text) is
  'SECURITY DEFINER. Placement operator or super admin. Institution comes from current_app_user_institution_id(). DRAFT to OPEN for a non-OPEN audience requires a current eligible snapshot or a same-institution manual inclusion. OPEN audience does not. Does not write eligibility.';

revoke all on function public.transition_placement_drive(uuid, text, text, text) from public, anon;
grant execute on function public.transition_placement_drive(uuid, text, text, text) to authenticated;

create or replace function public.add_placement_drive_participant(
  p_drive_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_student public.student_profiles%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_now timestamptz;
  v_in_snapshot boolean;
  v_generation_id uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_PARTICIPANT_FORBIDDEN';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_PARTICIPANT_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null or p_student_id is null then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;
  if v_drive.status <> 'OPEN' then
    raise exception 'PLACEMENT_PARTICIPANT_DRIVE_NOT_OPEN';
  end if;

  select * into v_student
  from public.student_profiles
  where id = p_student_id
    and institution_id = v_inst
    and status = 'ACTIVE';
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;

  v_in_snapshot := false;
  v_generation_id := null;
  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;
  if found then
    select * into v_generation
    from public.placement_eligibility_generations
    where drive_id = v_drive.id
      and institution_id = v_inst
      and rule_version = v_rule.rule_version;
    if found then
      v_in_snapshot := exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = v_drive.id
          and s.institution_id = v_inst
          and s.student_id = v_student.id
          and s.rule_version = v_rule.rule_version
          and s.eligible = true
      );
      if v_in_snapshot then
        v_generation_id := v_generation.id;
      end if;
    end if;
  end if;

  if not v_in_snapshot and not exists (
    select 1
    from public.placement_candidate_inclusions i
    where i.drive_id = v_drive.id
      and i.institution_id = v_inst
      and i.student_id = v_student.id
  ) then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_student.id;
  if found and v_existing.status = 'NOT_INTERESTED' then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_INTERESTED';
  end if;
  if found then
    raise exception 'PLACEMENT_PARTICIPANT_DUPLICATE';
  end if;

  v_now := now();
  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_student.id, v_generation_id, 'REGISTERED', v_now
  )
  returning * into v_registration;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    v_inst,
    auth.uid(),
    case when public.is_placements_admin() then 'MODULE_ADMIN' else 'PLACEMENT_COORDINATOR' end,
    'PLACEMENT_DRIVE_REGISTERED',
    'PLACEMENT_REGISTRATION',
    v_registration.id,
    null,
    jsonb_build_object(
      'registration_id', v_registration.id,
      'drive_id', v_registration.drive_id,
      'student_id', v_registration.student_id,
      'status', v_registration.status,
      'eligibility_generation_id', v_registration.eligibility_generation_id,
      'source', 'placement_staff'
    ),
    null,
    jsonb_build_object('source', 'add_placement_drive_participant')
  );

  return jsonb_build_object(
    'id', v_registration.id,
    'drive_id', v_registration.drive_id,
    'student_id', v_registration.student_id,
    'status', v_registration.status,
    'eligibility_generation_id', v_registration.eligibility_generation_id
  );
end;
$$;

revoke all on function public.add_placement_drive_participant(uuid, uuid) from public, anon;
grant execute on function public.add_placement_drive_participant(uuid, uuid) to authenticated;

comment on function public.add_placement_drive_participant(uuid, uuid) is
  'SECURITY DEFINER. Active placement operator, caller institution only. Drive must be OPEN. Student must be an active same-institution profile in the current eligible snapshot or in placement_candidate_inclusions. Manual inclusion does not require an eligibility generation. Does not check the student registration window. Does not write eligibility or inclusions.';

