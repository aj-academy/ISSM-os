-- Open opportunity audience.
-- Additive. Existing drives stay RESTRICTED.
-- Drive status OPEN remains the registration lifecycle.
-- application_audience OPEN lets any active same-institution student discover and respond.
-- It does not write eligibility snapshots or candidate inclusions.

alter table public.placement_drives
  add column application_audience text not null default 'RESTRICTED';

alter table public.placement_drives
  add constraint placement_drives_application_audience_check
  check (application_audience in ('RESTRICTED', 'OPEN'));

comment on column public.placement_drives.application_audience is
  'Who may discover and respond while registration is open. RESTRICTED keeps eligible-or-included. OPEN allows any active student in the institution. Not a drive lifecycle status.';

create or replace function public.list_own_placement_opportunities()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_student uuid;
begin
  if auth.uid() is null
    or not public.is_student()
    or not public.current_app_user_is_active() then
    return '[]'::jsonb;
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;

  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'drive_id', d.id,
      'drive_code', d.drive_code,
      'title', d.title,
      'company_name', c.company_name,
      'job_role', d.job_role,
      'job_location', d.job_location,
      'work_mode', d.work_mode,
      'drive_start_at', d.drive_start_at,
      'registration_opens_at', d.registration_opens_at,
      'registration_deadline', d.registration_deadline,
      'status', d.status,
      'existing_response', r.status,
      'rule_version', g.rule_version,
      'is_eligible', exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = d.id
          and s.institution_id = v_inst
          and s.student_id = v_student
          and s.rule_version = g.rule_version
          and s.eligible = true
      )
    ) order by d.registration_deadline asc nulls last)
    from public.placement_drives d
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    join lateral (
      select generations.rule_version
      from public.placement_eligibility_generations generations
      where generations.drive_id = d.id
        and generations.institution_id = d.institution_id
      order by generations.rule_version desc
      limit 1
    ) g on true
    left join public.placement_registrations r
      on r.drive_id = d.id
     and r.institution_id = d.institution_id
     and r.student_id = v_student
    where d.institution_id = v_inst
      and d.status = 'OPEN'
      and d.registration_opens_at is not null
      and d.registration_deadline is not null
      and now() >= d.registration_opens_at
      and now() <= d.registration_deadline
      and (
        d.application_audience = 'OPEN'
        or exists (
          select 1
          from public.placement_eligibility_snapshots s
          where s.drive_id = d.id
            and s.institution_id = v_inst
            and s.student_id = v_student
            and s.rule_version = g.rule_version
            and s.eligible = true
        )
        or exists (
          select 1
          from public.placement_candidate_inclusions i
          where i.drive_id = d.id
            and i.institution_id = v_inst
            and i.student_id = v_student
        )
      )
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_own_placement_opportunities() is
  'SECURITY DEFINER. Own active student, same institution. Open drives inside the registration window. RESTRICTED drives require the current eligible snapshot or the caller inclusion. OPEN drives are visible without either. is_eligible is true only for the current eligible snapshot. Omits contacts and internal notes. Does not write eligibility, inclusions, or registrations.';

create or replace function public.respond_to_placement_drive(
  p_drive_id uuid,
  p_response text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_student public.student_profiles%rowtype;
  v_drive public.placement_drives%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_action text;
  v_now timestamptz;
  v_allowed boolean;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_REGISTRATION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_REGISTRATION_INACTIVE';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_REGISTRATION_NOT_STUDENT';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;
  if p_response is null or p_response not in ('REGISTERED', 'NOT_INTERESTED') then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;

  select * into v_student
  from public.student_profiles
  where user_id = auth.uid()
    and institution_id = v_inst;
  if not found or v_student.status is distinct from 'ACTIVE' then
    raise exception 'PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_REGISTRATION_DRIVE_NOT_FOUND';
  end if;
  if v_drive.status <> 'OPEN' then
    raise exception 'PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN';
  end if;

  v_now := now();
  if v_drive.registration_opens_at is null or v_drive.registration_deadline is null then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now < v_drive.registration_opens_at then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now > v_drive.registration_deadline then
    raise exception 'PLACEMENT_REGISTRATION_CLOSED';
  end if;

  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;
  if not found then
    raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
  end if;

  select * into v_generation
  from public.placement_eligibility_generations
  where drive_id = v_drive.id
    and institution_id = v_inst
    and rule_version = v_rule.rule_version;
  if not found then
    raise exception 'PLACEMENT_REGISTRATION_ELIGIBILITY_STALE';
  end if;

  v_allowed := exists (
    select 1
    from public.placement_eligibility_snapshots s
    where s.drive_id = v_drive.id
      and s.institution_id = v_inst
      and s.student_id = v_student.id
      and s.rule_version = v_rule.rule_version
      and s.eligible = true
  ) or exists (
    select 1
    from public.placement_candidate_inclusions i
    where i.drive_id = v_drive.id
      and i.student_id = v_student.id
  );
  if v_drive.application_audience is distinct from 'OPEN' and not v_allowed then
    raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_student.id;
  if found then
    raise exception 'PLACEMENT_REGISTRATION_ALREADY_RESPONDED';
  end if;

  v_action := case p_response
    when 'REGISTERED' then 'PLACEMENT_DRIVE_REGISTERED'
    when 'NOT_INTERESTED' then 'PLACEMENT_DRIVE_NOT_INTERESTED'
    else null
  end;

  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_student.id, v_generation.id, p_response, v_now
  )
  returning * into v_registration;

  perform public.placement_registration_write_required_audit(
    v_action,
    v_registration.id,
    null,
    jsonb_build_object(
      'registration_id', v_registration.id,
      'drive_id', v_registration.drive_id,
      'student_id', v_registration.student_id,
      'eligibility_generation_id', v_registration.eligibility_generation_id,
      'status', v_registration.status,
      'responded_at', v_registration.responded_at
    ),
    null
  );

  return jsonb_build_object(
    'id', v_registration.id,
    'institution_id', v_registration.institution_id,
    'drive_id', v_registration.drive_id,
    'student_id', v_registration.student_id,
    'eligibility_generation_id', v_registration.eligibility_generation_id,
    'status', v_registration.status,
    'responded_at', v_registration.responded_at,
    'created_at', v_registration.created_at,
    'updated_at', v_registration.updated_at
  );
end;
$$;

comment on function public.respond_to_placement_drive(uuid, text) is
  'SECURITY DEFINER. Authenticated active student only. RESTRICTED drives require current eligibility or the caller inclusion. OPEN drives accept the same-institution student without creating eligibility or an inclusion. One registration per drive and student. eligibility_generation_id is the current generation and does not by itself mean the student was eligible.';
