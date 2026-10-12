-- ISSM College OS
-- Academics ↔ Admissions handover authorization bridge.
-- Narrow SECURITY DEFINER RPCs only. No new tables/columns/enums.
-- Does NOT broaden Admissions table RLS.
-- Does NOT grant Academics write on admission_offering_academic_mappings.
-- Does NOT implement per-student Section allocation.
-- Mapping remains offering-level and Admissions-owned.

-- ---------------------------------------------------------------------------
-- Internal finalize core (no caller authorization — wrappers only)
-- ---------------------------------------------------------------------------
create or replace function public._finalize_admission_student_handover_core(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_map public.admission_offering_academic_mappings%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_user public.users%rowtype;
  v_student public.student_profiles%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_full_name text;
  v_student_created boolean := false;
  v_enrol_created boolean := false;
  v_handover_exists boolean := false;
begin
  if v_inst is null or auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be handed over';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  if v_app.awarding_university_id is distinct from v_conf.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: application awarding university does not match confirmation';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  select * into v_map
  from public.admission_offering_academic_mappings
  where admission_program_offering_id = v_conf.admission_program_offering_id
    and awarding_university_id = v_conf.awarding_university_id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select * into v_user
  from public.users
  where id = p_user_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: resolved user was not found in this institution';
  end if;
  if v_user.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: resolved user is not ACTIVE';
  end if;

  if v_applicant.user_id is null then
    update public.admission_applicants
    set user_id = p_user_id,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_applicant.id
      and institution_id = v_inst;
  elsif v_applicant.user_id is distinct from p_user_id then
    raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
  end if;

  v_full_name := btrim(concat_ws(' ',
    v_applicant.first_name,
    nullif(v_applicant.middle_name, ''),
    v_applicant.last_name
  ));

  select * into v_student
  from public.student_profiles
  where user_id = p_user_id
  for update;

  if found then
    if v_student.institution_id is distinct from v_inst then
      raise exception 'ADMISSIONS_VALIDATION: CROSS_INSTITUTION_IDENTITY';
    end if;
    if lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_applicant.email))
       and lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_user.email)) then
      if lower(btrim(coalesce(v_user.email, ''))) is distinct from lower(btrim(v_applicant.email)) then
        raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
      end if;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  select * into v_enrol
  from public.student_academic_enrolments
  where student_profile_id = v_student.id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;

  if found then
    if v_enrol.programme_id is distinct from v_map.programme_id
       or v_enrol.batch_id is distinct from v_map.batch_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
    if v_enrol.awarding_university_id is null then
      update public.student_academic_enrolments
      set awarding_university_id = v_conf.awarding_university_id,
          updated_at = now()
      where id = v_enrol.id
        and institution_id = v_inst
      returning * into v_enrol;
    elsif v_enrol.awarding_university_id is distinct from v_conf.awarding_university_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
  else
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id,
      semester_id, section_id, awarding_university_id, status, effective_from,
      created_by
    ) values (
      v_inst, v_student.id, v_map.programme_id, v_map.batch_id,
      v_map.semester_id, v_map.section_id, v_conf.awarding_university_id,
      'ACTIVE', current_date,
      auth.uid()
    )
    returning * into v_enrol;
    v_enrol_created := true;
  end if;

  if not v_handover_exists then
    insert into public.admission_student_handovers (
      institution_id, admission_confirmation_id, application_id, applicant_id,
      user_id, resolved_user_id, student_profile_id, admission_program_offering_id, programme_id,
      academic_batch_id, academic_semester_id, academic_section_id,
      academic_enrollment_id, status, started_at, completed_at,
      attempt_count, last_attempt_at,
      created_by, updated_by
    ) values (
      v_inst, p_confirmation_id, v_conf.application_id, v_conf.applicant_id,
      p_user_id, p_user_id, v_student.id, v_conf.admission_program_offering_id, v_map.programme_id,
      v_map.batch_id, v_map.semester_id, v_map.section_id,
      v_enrol.id, 'COMPLETED', now(), now(),
      1, now(),
      auth.uid(), auth.uid()
    )
    returning * into v_handover;
  else
    update public.admission_student_handovers
    set user_id = p_user_id,
        resolved_user_id = coalesce(resolved_user_id, p_user_id),
        student_profile_id = v_student.id,
        programme_id = v_map.programme_id,
        academic_batch_id = v_map.batch_id,
        academic_semester_id = v_map.semester_id,
        academic_section_id = v_map.section_id,
        academic_enrollment_id = v_enrol.id,
        status = 'COMPLETED',
        failure_code = null,
        failure_reason = null,
        failed_at = null,
        started_at = coalesce(started_at, now()),
        completed_at = now(),
        last_attempt_at = now(),
        attempt_count = greatest(coalesce(attempt_count, 0), 1),
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_handover.id
      and institution_id = v_inst
    returning * into v_handover;
  end if;

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values
    (v_inst, v_handover.id, 'HANDOVER_STARTED', null, auth.uid()),
    (
      v_inst, v_handover.id,
      case when v_student_created then 'STUDENT_PROFILE_CREATED' else 'STUDENT_PROFILE_REUSED' end,
      v_student.register_number, auth.uid()
    ),
    (
      v_inst, v_handover.id,
      case when v_enrol_created then 'ACADEMIC_ENROLLMENT_CREATED' else 'ACADEMIC_ENROLLMENT_REUSED' end,
      null, auth.uid()
    ),
    (v_inst, v_handover.id, 'HANDOVER_COMPLETED', null, auth.uid());

  perform public.admissions_crm_write_required_audit(
    'STUDENT_HANDOVER_COMPLETED',
    'ADMISSION_STUDENT_HANDOVER',
    v_handover.id,
    null,
    jsonb_build_object(
      'id', v_handover.id,
      'confirmation_id', v_handover.admission_confirmation_id,
      'user_id', v_handover.user_id,
      'student_profile_id', v_handover.student_profile_id,
      'academic_enrollment_id', v_handover.academic_enrollment_id,
      'awarding_university_id', v_conf.awarding_university_id,
      'status', v_handover.status,
      'actor_user_id', auth.uid()
    )
  );

  return v_handover;
end;
$$;

revoke all on function public._finalize_admission_student_handover_core(uuid, uuid, text)
  from public, anon, authenticated;

comment on function public._finalize_admission_student_handover_core(uuid, uuid, text) is
  'Internal SECURITY DEFINER core for admission→student finalize. Call only from authorized wrappers. Not granted to authenticated.';

-- ---------------------------------------------------------------------------
-- Admissions wrapper (unchanged external contract)
-- ---------------------------------------------------------------------------
create or replace function public.finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admissions_confirmation_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  return public._finalize_admission_student_handover_core(
    p_confirmation_id,
    p_user_id,
    p_register_number
  );
end;
$$;

revoke all on function public.finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;

comment on function public.finalize_admission_student_handover(uuid, uuid, text) is
  'Admissions confirmation-manager wrapper around shared handover finalize core.';

-- ---------------------------------------------------------------------------
-- Academics activation wrapper
-- ---------------------------------------------------------------------------
create or replace function public.academics_finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_map_id uuid;
  v_handover public.admission_student_handovers%rowtype;
  v_expected_user_id uuid;
  v_result public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ACADEMICS_VALIDATION: only CONFIRMED admissions can be activated';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ACADEMICS_VALIDATION: Academic mapping is not configured for the confirmed awarding university.';
  end if;

  select m.id into v_map_id
  from public.admission_offering_academic_mappings m
  where m.admission_program_offering_id = v_conf.admission_program_offering_id
    and m.awarding_university_id = v_conf.awarding_university_id
    and m.institution_id = v_inst
    and m.status = 'ACTIVE'
  limit 1;
  if v_map_id is null then
    raise exception 'ACADEMICS_VALIDATION: Admissions academic mapping is required before activation';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: applicant was not found';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst;

  if found then
    if v_handover.status in ('NEEDS_REVIEW', 'FAILED')
       or coalesce(v_handover.failure_code, '') like 'IDENTITY_%' then
      raise exception 'ACADEMICS_VALIDATION: Student identity or handover requires Admissions review';
    end if;
    if v_handover.status not in ('COMPLETED', 'PENDING', 'NEEDS_RETRY') then
      raise exception 'ACADEMICS_VALIDATION: Handover is not ready for academic activation';
    end if;
    -- Admissions-owned identity. resolved_user_id wins over handover.user_id, then applicant.user_id.
    v_expected_user_id := coalesce(v_handover.resolved_user_id, v_handover.user_id, v_applicant.user_id);
  else
    v_expected_user_id := v_applicant.user_id;
  end if;

  if v_expected_user_id is null then
    raise exception 'ACADEMICS_VALIDATION: Admissions identity resolution is required before activation';
  end if;
  if p_user_id is not null and p_user_id is distinct from v_expected_user_id then
    raise exception 'ACADEMICS_VALIDATION: resolved student identity does not match Admissions';
  end if;

  if found and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  v_result := public._finalize_admission_student_handover_core(
    p_confirmation_id,
    v_expected_user_id,
    p_register_number
  );

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values (
    v_inst,
    v_result.id,
    'HANDOVER_ACTIVATED_BY_ACADEMICS',
    'activated_by_module=ACADEMICS',
    auth.uid()
  );

  return v_result;
end;
$$;

revoke all on function public.academics_finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.academics_finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;

comment on function public.academics_finalize_admission_student_handover(uuid, uuid, text) is
  'Academics MODULE_ADMIN activation wrapper. Reuses shared finalize core. Does not write offering mappings.';

-- ---------------------------------------------------------------------------
-- Derived workspace status helper (SQL, no new column)
-- ---------------------------------------------------------------------------
create or replace function public.academics_admission_handover_workspace_status(
  p_confirmation_status text,
  p_mapping_present boolean,
  p_handover_status text,
  p_failure_code text
)
returns text
language sql
immutable
as $$
  select case
    when p_confirmation_status is distinct from 'CONFIRMED' then 'EXCEPTIONS'
    when p_handover_status = 'COMPLETED' then 'ACTIVATED'
    when p_handover_status in ('NEEDS_REVIEW', 'FAILED')
      or coalesce(p_failure_code, '') like 'IDENTITY_%' then 'EXCEPTIONS'
    when not coalesce(p_mapping_present, false) then 'AWAITING_SETUP'
    when p_handover_status is null
      or p_handover_status in ('PENDING', 'NEEDS_RETRY') then 'READY'
    else 'EXCEPTIONS'
  end;
$$;

revoke all on function public.academics_admission_handover_workspace_status(text, boolean, text, text)
  from public, anon;
grant execute on function public.academics_admission_handover_workspace_status(text, boolean, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Academics list read model
-- ---------------------------------------------------------------------------
create or replace function public.academics_list_admission_handovers(
  p_workspace_status text default null,
  p_search text default null,
  p_programme_id uuid default null,
  p_confirmed_from date default null,
  p_confirmed_to date default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  total_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_status text := nullif(upper(btrim(coalesce(p_workspace_status, ''))), '');
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  if v_status is not null
     and v_status not in ('AWAITING_SETUP', 'READY', 'ACTIVATED', 'EXCEPTIONS') then
    raise exception 'ACADEMICS_VALIDATION: invalid workspace status filter';
  end if;

  return query
  with base as (
    select
      c.id as confirmation_id,
      h.id as handover_id,
      coalesce(
        nullif(btrim(c.snapshot_applicant_name), ''),
        btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
      ) as student_name,
      c.admission_number,
      coalesce(c.snapshot_application_number, app.application_number) as application_number,
      a.email,
      a.mobile,
      coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
      coalesce(
        nullif(btrim(c.snapshot_programme_name), ''),
        p.name,
        o.name
      ) as programme_name,
      (c.confirmed_at at time zone 'UTC')::date as admission_date,
      c.status as admission_status,
      h.status as handover_status,
      (m.id is not null) as mapping_present,
      coalesce(ay.name, ay.code, b.code) as academic_year_label,
      sem.name as semester_name,
      sec.name as section_name,
      null::text as specialization_name,
      h.student_profile_id,
      h.failure_code,
      h.failure_reason,
      h.last_attempt_at,
      coalesce(h.resolved_user_id, h.user_id, a.user_id) as trusted_user_id,
      case
        when public.academics_admission_handover_workspace_status(
          c.status,
          m.id is not null,
          h.status,
          h.failure_code
        ) = 'READY'
         and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
          then 'EXCEPTIONS'
        else public.academics_admission_handover_workspace_status(
          c.status,
          m.id is not null,
          h.status,
          h.failure_code
        )
      end as workspace_status
    from public.admission_confirmations c
    join public.admission_applicants a
      on a.id = c.applicant_id
     and a.institution_id = c.institution_id
    join public.admission_applications app
      on app.id = c.application_id
     and app.institution_id = c.institution_id
    join public.admission_program_offerings o
      on o.id = c.admission_program_offering_id
     and o.institution_id = c.institution_id
    left join public.admission_student_handovers h
      on h.admission_confirmation_id = c.id
     and h.institution_id = c.institution_id
    left join public.admission_offering_academic_mappings m
      on m.admission_program_offering_id = c.admission_program_offering_id
     and m.institution_id = c.institution_id
     and m.status = 'ACTIVE'
     and m.awarding_university_id is not distinct from c.awarding_university_id
    left join public.programmes p
      on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
    left join public.batches b
      on b.id = coalesce(h.academic_batch_id, m.batch_id)
    left join public.academic_years ay
      on ay.id = b.academic_year_id
    left join public.semesters sem
      on sem.id = coalesce(h.academic_semester_id, m.semester_id)
    left join public.sections sec
      on sec.id = coalesce(h.academic_section_id, m.section_id)
    where c.institution_id = v_inst
      and c.status = 'CONFIRMED'
      and (p_programme_id is null or coalesce(h.programme_id, m.programme_id, o.programme_id) = p_programme_id)
      and (p_confirmed_from is null or (c.confirmed_at at time zone 'UTC')::date >= p_confirmed_from)
      and (p_confirmed_to is null or (c.confirmed_at at time zone 'UTC')::date <= p_confirmed_to)
      and (
        v_search is null
        or c.admission_number ilike '%' || v_search || '%'
        or coalesce(c.snapshot_application_number, app.application_number) ilike '%' || v_search || '%'
        or coalesce(c.snapshot_applicant_name, '') ilike '%' || v_search || '%'
        or a.email ilike '%' || v_search || '%'
        or coalesce(a.mobile, '') ilike '%' || v_search || '%'
        or a.first_name ilike '%' || v_search || '%'
        or a.last_name ilike '%' || v_search || '%'
      )
  ),
  filtered as (
    select *
    from base b
    where v_status is null or b.workspace_status = v_status
  ),
  counted as (
    select count(*)::bigint as total_count from filtered
  )
  select
    f.confirmation_id,
    f.handover_id,
    f.student_name,
    f.admission_number,
    f.application_number,
    f.email,
    f.mobile,
    f.programme_id,
    f.programme_name,
    f.admission_date,
    f.admission_status,
    f.handover_status,
    f.workspace_status,
    f.mapping_present,
    f.academic_year_label,
    f.semester_name,
    f.section_name,
    f.specialization_name,
    f.student_profile_id,
    f.failure_code,
    f.failure_reason,
    f.last_attempt_at,
    case
      when f.workspace_status = 'ACTIVATED' then 'Activated in Academics'
      when f.workspace_status = 'READY' then 'Ready for academic activation'
      when f.workspace_status = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when f.workspace_status = 'EXCEPTIONS' and f.trusted_user_id is null
        then 'Admissions identity resolution is required before activation'
      when f.workspace_status = 'EXCEPTIONS'
        then coalesce(nullif(btrim(f.failure_reason), ''), 'Handover requires review')
      else 'Review required'
    end as readiness_summary,
    c.total_count
  from filtered f
  cross join counted c
  order by
    case f.workspace_status
      when 'EXCEPTIONS' then 0
      when 'AWAITING_SETUP' then 1
      when 'READY' then 2
      else 3
    end,
    f.admission_date desc nulls last,
    f.student_name asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.academics_list_admission_handovers(text, text, uuid, date, date, integer, integer)
  from public, anon;
grant execute on function public.academics_list_admission_handovers(text, text, uuid, date, date, integer, integer)
  to authenticated;

comment on function public.academics_list_admission_handovers(text, text, uuid, date, date, integer, integer) is
  'Paginated Academics MODULE_ADMIN read model for confirmed admission handovers. No Admissions table SELECT grant.';

-- ---------------------------------------------------------------------------
-- Academics detail read model
-- ---------------------------------------------------------------------------
create or replace function public.academics_get_admission_handover(
  p_confirmation_id uuid
)
returns table (
  confirmation_id uuid,
  handover_id uuid,
  student_name text,
  admission_number text,
  application_number text,
  email text,
  mobile text,
  programme_id uuid,
  programme_name text,
  admission_date date,
  admission_status text,
  handover_status text,
  workspace_status text,
  mapping_present boolean,
  academic_year_label text,
  semester_name text,
  section_name text,
  specialization_name text,
  student_profile_id uuid,
  linked_user_id uuid,
  resolved_user_id uuid,
  register_number_preview text,
  can_activate boolean,
  failure_code text,
  failure_reason text,
  last_attempt_at timestamptz,
  readiness_summary text,
  mapping_note text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  return query
  select
    c.id as confirmation_id,
    h.id as handover_id,
    coalesce(
      nullif(btrim(c.snapshot_applicant_name), ''),
      btrim(concat_ws(' ', a.first_name, nullif(a.middle_name, ''), a.last_name))
    ) as student_name,
    c.admission_number,
    coalesce(c.snapshot_application_number, app.application_number) as application_number,
    a.email,
    a.mobile,
    coalesce(h.programme_id, m.programme_id, o.programme_id) as programme_id,
    coalesce(
      nullif(btrim(c.snapshot_programme_name), ''),
      p.name,
      o.name
    ) as programme_name,
    (c.confirmed_at at time zone 'UTC')::date as admission_date,
    c.status as admission_status,
    h.status as handover_status,
    case
      when public.academics_admission_handover_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code
      ) = 'READY'
       and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
        then 'EXCEPTIONS'
      else public.academics_admission_handover_workspace_status(
        c.status,
        m.id is not null,
        h.status,
        h.failure_code
      )
    end as workspace_status,
    (m.id is not null) as mapping_present,
    coalesce(ay.name, ay.code, b.code) as academic_year_label,
    sem.name as semester_name,
    sec.name as section_name,
    null::text as specialization_name,
    h.student_profile_id,
    a.user_id as linked_user_id,
    h.resolved_user_id,
    replace(c.admission_number, 'ISSM-ADMNO-', 'ISSM-REG-') as register_number_preview,
    (
      c.status = 'CONFIRMED'
      and m.id is not null
      and coalesce(h.resolved_user_id, h.user_id, a.user_id) is not null
      and (
        h.id is null
        or (
          h.status in ('PENDING', 'NEEDS_RETRY')
          and coalesce(h.failure_code, '') not like 'IDENTITY_%'
        )
      )
    ) as can_activate,
    h.failure_code,
    h.failure_reason,
    h.last_attempt_at,
    case
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'ACTIVATED' then 'Activated in Academics'
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'READY' then 'Ready for academic activation'
      when (
        case
          when public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          ) = 'READY'
           and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
            then 'EXCEPTIONS'
          else public.academics_admission_handover_workspace_status(
            c.status, m.id is not null, h.status, h.failure_code
          )
        end
      ) = 'AWAITING_SETUP' then 'Admissions academic mapping required'
      when coalesce(h.resolved_user_id, h.user_id, a.user_id) is null
        then 'Admissions identity resolution is required before activation'
      else coalesce(nullif(btrim(h.failure_reason), ''), 'Handover requires Admissions review')
    end as readiness_summary,
    case
      when m.id is not null then
        'This academic mapping applies to this admissions intake and may affect other students from the same intake.'
      else
        'Academic mapping for this admissions intake has not been completed. Contact Admissions Admin to configure this intake.'
    end as mapping_note
  from public.admission_confirmations c
  join public.admission_applicants a
    on a.id = c.applicant_id
   and a.institution_id = c.institution_id
  join public.admission_applications app
    on app.id = c.application_id
   and app.institution_id = c.institution_id
  join public.admission_program_offerings o
    on o.id = c.admission_program_offering_id
   and o.institution_id = c.institution_id
  left join public.admission_student_handovers h
    on h.admission_confirmation_id = c.id
   and h.institution_id = c.institution_id
  left join public.admission_offering_academic_mappings m
    on m.admission_program_offering_id = c.admission_program_offering_id
   and m.institution_id = c.institution_id
   and m.status = 'ACTIVE'
   and m.awarding_university_id is not distinct from c.awarding_university_id
  left join public.programmes p
    on p.id = coalesce(h.programme_id, m.programme_id, o.programme_id)
  left join public.batches b
    on b.id = coalesce(h.academic_batch_id, m.batch_id)
  left join public.academic_years ay
    on ay.id = b.academic_year_id
  left join public.semesters sem
    on sem.id = coalesce(h.academic_semester_id, m.semester_id)
  left join public.sections sec
    on sec.id = coalesce(h.academic_section_id, m.section_id)
  where c.id = p_confirmation_id
    and c.institution_id = v_inst;
end;
$$;

revoke all on function public.academics_get_admission_handover(uuid)
  from public, anon;
grant execute on function public.academics_get_admission_handover(uuid)
  to authenticated;

comment on function public.academics_get_admission_handover(uuid) is
  'Academics MODULE_ADMIN detail read for one confirmed admission handover. Minimized PII; no counsellor/source history.';
