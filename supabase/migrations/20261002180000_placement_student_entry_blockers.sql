-- Placement student entry blockers.
-- Additive. Does not edit applied migrations.
-- 1. Placement operators may SELECT same-institution academic masters used by eligibility.
--    No academic INSERT, UPDATE, or DELETE is granted by these policies.
-- 2. application_audience OPEN may move DRAFT to OPEN without an eligibility generation.
--    RESTRICTED keeps the current generation prerequisite.
-- 3. placement_registrations.eligibility_generation_id was uuid NOT NULL, with
--    placement_registrations_eligibility_generation_id_fkey and
--    placement_registrations_generation_institution_fkey.
--    DROP NOT NULL only. Both foreign keys stay. A null generation id is valid
--    for a pure OPEN self-application and does not invent a generation.

create policy programmes_select_placement_operator
  on public.programmes
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

comment on policy programmes_select_placement_operator on public.programmes is
  'Placement operators may read programmes in their institution for eligibility. Write remains academic-admin only.';

create policy batches_select_placement_operator
  on public.batches
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

comment on policy batches_select_placement_operator on public.batches is
  'Placement operators may read batches in their institution for eligibility. Write remains academic-admin only.';

create policy semesters_select_placement_operator
  on public.semesters
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

comment on policy semesters_select_placement_operator on public.semesters is
  'Placement operators may read semesters in their institution for eligibility. Write remains academic-admin only.';

create policy sections_select_placement_operator
  on public.sections
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

comment on policy sections_select_placement_operator on public.sections is
  'Placement operators may read sections in their institution for eligibility. Write remains academic-admin only.';

create policy specializations_select_placement_operator
  on public.specializations
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_placement_operator()
  );

comment on policy specializations_select_placement_operator on public.specializations is
  'Placement operators may read specializations in their institution for eligibility. Write remains academic-admin only.';

alter table public.placement_registrations
  alter column eligibility_generation_id drop not null;

comment on column public.placement_registrations.eligibility_generation_id is
  'Eligibility generation when a restricted response used the current generation. Null when an OPEN self-application has no generation. Not proof the student was eligible.';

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
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_action text;
  v_reason text;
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
      select * into v_rule
      from public.placement_eligibility_rules
      where drive_id = v_drive.id
        and institution_id = v_inst
      order by rule_version desc
      limit 1;
      if not found then
        raise exception 'PLACEMENT_DRIVE_ELIGIBILITY';
      end if;
      select * into v_generation
      from public.placement_eligibility_generations g
      where g.drive_id = v_drive.id
        and g.institution_id = v_inst
        and g.rule_version = v_rule.rule_version;
      if not found then
        raise exception 'PLACEMENT_DRIVE_ELIGIBILITY';
      end if;
      if v_generation.total_evaluated <= 0 then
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
  'SECURITY DEFINER. Placement operator or super admin. DRAFT to OPEN for RESTRICTED still requires a current eligibility generation with total_evaluated > 0. OPEN audience does not. Schedule, institution, and other transitions are unchanged.';

revoke all on function public.transition_placement_drive(uuid, text, text, text) from public, anon;
grant execute on function public.transition_placement_drive(uuid, text, text, text) to authenticated;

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
          and g.rule_version is not null
          and s.rule_version = g.rule_version
          and s.eligible = true
      )
    ) order by d.registration_deadline asc nulls last)
    from public.placement_drives d
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    left join lateral (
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
        or (
          g.rule_version is not null
          and (
            exists (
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
        )
      )
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_own_placement_opportunities() is
  'SECURITY DEFINER. Own active student, same institution, open registration window. OPEN audience does not require an eligibility generation. RESTRICTED still requires the current generation and an eligible snapshot or the caller inclusion. is_eligible is snapshot-only.';

revoke all on function public.list_own_placement_opportunities() from public, anon;
grant execute on function public.list_own_placement_opportunities() to authenticated;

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
  v_generation_id uuid;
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

  v_generation_id := null;
  if v_drive.application_audience is distinct from 'OPEN' then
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
    if not v_allowed then
      raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
    end if;
    v_generation_id := v_generation.id;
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
    v_inst, v_drive.id, v_student.id, v_generation_id, p_response, v_now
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
  'SECURITY DEFINER. Authenticated active student only. RESTRICTED drives require current eligibility or the caller inclusion and store that generation id. OPEN drives accept the same-institution student with a null generation id when none exists. Does not write eligibility or inclusions.';

revoke all on function public.respond_to_placement_drive(uuid, text) from public, anon;
grant execute on function public.respond_to_placement_drive(uuid, text) to authenticated;
