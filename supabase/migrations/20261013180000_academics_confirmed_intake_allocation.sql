-- Academics confirmed-admissions intake.
-- Admissions finalize no longer creates an active student or enrolment.
-- Academics passes the selected batch, semester, and section into a new
-- core overload. The previous three-argument core remains for already
-- deployed internal callers and is not granted to authenticated.
-- Historical COMPLETED handovers are returned unchanged.

create or replace function public._finalize_admission_student_handover_core(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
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
  v_campus_status text;
  v_section_campus uuid;
  v_batch_campus uuid;
  v_enrolment_section_campus uuid;
  v_programme_id uuid;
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
    raise exception 'ADMISSIONS_VALIDATION: University is not set';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_conf.campus_id is null then
    if v_handover_exists and v_handover.status = 'COMPLETED' then
      return v_handover;
    end if;
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if not public.is_global_super_admin()
     and public.current_app_user_campus_id() is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select campus.status
    into v_campus_status
  from public.campuses campus
  where campus.id = v_conf.campus_id
    and campus.institution_id = v_inst;
  if v_campus_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_campus_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  if v_app.awarding_university_id is distinct from v_conf.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: application awarding university does not match confirmation';
  end if;
  if v_app.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  if p_batch_id is null or p_semester_id is null or p_section_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select an academic batch, semester, and section';
  end if;

  select offering.programme_id
    into v_programme_id
  from public.admission_program_offerings offering
  where offering.id = v_conf.admission_program_offering_id
    and offering.institution_id = v_inst;
  if v_programme_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Programme offering was not found';
  end if;

  if not exists (
    select 1
    from public.batches batch
    where batch.id = p_batch_id
      and batch.institution_id = v_inst
      and batch.programme_id = v_programme_id
      and batch.campus_id = v_conf.campus_id
      and batch.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Academic batch is not an active batch for this programme and campus';
  end if;

  if not exists (
    select 1
    from public.semesters semester
    where semester.id = p_semester_id
      and semester.institution_id = v_inst
      and semester.programme_id = v_programme_id
      and semester.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Semester is not an active semester for this programme';
  end if;

  if not exists (
    select 1
    from public.sections section
    where section.id = p_section_id
      and section.institution_id = v_inst
      and section.batch_id = p_batch_id
      and section.semester_id = p_semester_id
      and section.campus_id = v_conf.campus_id
      and section.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Section does not belong to the selected batch, semester, and campus';
  end if;

  if exists (
    select 1
    from public.admission_offering_academic_mappings mapped
    where mapped.institution_id = v_inst
      and mapped.status = 'ACTIVE'
      and mapped.awarding_university_id is not null
      and mapped.awarding_university_id is distinct from v_conf.awarding_university_id
      and (mapped.batch_id = p_batch_id or mapped.section_id = p_section_id)
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Academic batch belongs to a different awarding university';
  end if;

  if exists (
    select 1
    from public.admission_program_offering_universities link
    where link.admission_program_offering_id = v_conf.admission_program_offering_id
      and link.institution_id = v_inst
      and link.status = 'ACTIVE'
  ) and not exists (
    select 1
    from public.admission_program_offering_universities link
    where link.admission_program_offering_id = v_conf.admission_program_offering_id
      and link.institution_id = v_inst
      and link.awarding_university_id = v_conf.awarding_university_id
      and link.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Awarding university is not linked to this programme offering';
  end if;

  v_map.institution_id := v_inst;
  v_map.admission_program_offering_id := v_conf.admission_program_offering_id;
  v_map.awarding_university_id := v_conf.awarding_university_id;
  v_map.programme_id := v_programme_id;
  v_map.batch_id := p_batch_id;
  v_map.semester_id := p_semester_id;
  v_map.section_id := p_section_id;
  v_map.campus_id := v_conf.campus_id;
  v_map.status := 'ACTIVE';

  select section.campus_id
    into v_section_campus
  from public.sections section
  where section.id = v_map.section_id
    and section.institution_id = v_inst;
  select batch.campus_id
    into v_batch_campus
  from public.batches batch
  where batch.id = v_map.batch_id
    and batch.institution_id = v_inst;
  if v_section_campus is distinct from v_conf.campus_id
     or v_batch_campus is distinct from v_conf.campus_id
     or v_map.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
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
    if v_student.current_campus_id is not null
       and v_student.current_campus_id is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_student.current_campus_id is null then
      update public.student_profiles
      set current_campus_id = v_conf.campus_id,
          updated_by = auth.uid(),
          updated_at = now()
      where id = v_student.id
        and institution_id = v_inst
        and current_campus_id is null
      returning * into v_student;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, current_campus_id, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', v_conf.campus_id, auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  if v_student.current_campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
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
    select section.campus_id
      into v_enrolment_section_campus
    from public.sections section
    where section.id = v_enrol.section_id;
    if v_enrolment_section_campus is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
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
      'campus_id', v_conf.campus_id,
      'status', v_handover.status,
      'actor_user_id', auth.uid()
    )
  );

  return v_handover;
end;
$$;

revoke all on function public._finalize_admission_student_handover_core(uuid, uuid, text, uuid, uuid, uuid)
  from public, anon, authenticated;


comment on function public._finalize_admission_student_handover_core(uuid, uuid, text, uuid, uuid, uuid) is
  'Internal Academics intake finalize. Uses the selected batch, semester, and section. Does not read an offering academic mapping. Not granted to authenticated.';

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
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_handover public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_admissions_confirmation_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst;

  if found and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  raise exception 'ADMISSIONS_VALIDATION: Academic batch, semester, section, and student activation are completed by Academics';
end;
$$;

revoke all on function public.finalize_admission_student_handover(uuid, uuid, text)
  from public, anon;
grant execute on function public.finalize_admission_student_handover(uuid, uuid, text)
  to authenticated;

comment on function public.finalize_admission_student_handover(uuid, uuid, text) is
  'Admissions no longer activates a student. A COMPLETED handover is returned unchanged. Any other call raises ADMISSIONS_VALIDATION. Academic allocation and activation belong to academics_finalize_admission_student_handover.';

create or replace function public.academics_admission_handover_workspace_status(
  p_confirmation_status text,
  p_mapping_present boolean,
  p_handover_status text,
  p_failure_code text
)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_confirmation_status is distinct from 'CONFIRMED' then 'EXCEPTIONS'
    when p_handover_status = 'COMPLETED' then 'ACTIVATED'
    when p_handover_status in ('NEEDS_REVIEW', 'FAILED')
      or coalesce(p_failure_code, '') like 'IDENTITY_%' then 'EXCEPTIONS'
    when p_handover_status is null
      or p_handover_status in ('PENDING', 'NEEDS_RETRY') then 'READY'
    else 'EXCEPTIONS'
  end;
$$;

comment on function public.academics_admission_handover_workspace_status(text, boolean, text, text) is
  'Confirmed admissions are pending intake without an academic mapping. Mapping is not required before Academics allocates a batch, semester, and section. p_mapping_present is retained so existing callers keep the same signature.';

drop function if exists public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid);
drop function if exists public._academics_activate_admission_handover(uuid, uuid, text, uuid);

create or replace function public._academics_activate_admission_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_campus_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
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

  perform public.assert_current_app_user_campus_access(p_campus_id);

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
    and campus_id = p_campus_id
    and campus_id is not null;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ACADEMICS_VALIDATION: only CONFIRMED admissions can be activated';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ACADEMICS_VALIDATION: University is not set';
  end if;
  if p_batch_id is null or p_semester_id is null or p_section_id is null then
    raise exception 'ACADEMICS_VALIDATION: Select an academic batch, semester, and section';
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
    v_expected_user_id := coalesce(v_handover.resolved_user_id, v_handover.user_id, v_applicant.user_id);
  else
    v_expected_user_id := v_applicant.user_id;
  end if;

  if p_user_id is null then
    raise exception 'ACADEMICS_VALIDATION: Student identity is required before activation';
  end if;
  if v_expected_user_id is not null and p_user_id is distinct from v_expected_user_id then
    raise exception 'ACADEMICS_VALIDATION: resolved student identity does not match Admissions';
  end if;

  if found and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  v_result := public._finalize_admission_student_handover_core(
    p_confirmation_id,
    p_user_id,
    p_register_number,
    p_batch_id,
    p_semester_id,
    p_section_id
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

revoke all on function public._academics_activate_admission_handover(uuid, uuid, text, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.academics_finalize_admission_student_handover(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_campus_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_house_id uuid default null
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_house public.academic_houses%rowtype;
  v_result public.admission_student_handovers%rowtype;
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  perform public.assert_current_app_user_campus_access(p_campus_id);

  if p_batch_id is null or p_semester_id is null or p_section_id is null then
    raise exception 'ACADEMICS_VALIDATION: Select an academic batch, semester, and section';
  end if;

  if p_house_id is not null then
    select * into v_house
    from public.academic_houses house
    where house.id = p_house_id
      and house.institution_id = v_inst;
    if not found then
      raise exception 'HOUSE_NOT_FOUND';
    end if;
    if v_house.campus_id is distinct from p_campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_house.status <> 'ACTIVE' then
      raise exception 'HOUSE_INACTIVE';
    end if;
  end if;

  v_result := public._academics_activate_admission_handover(
    p_confirmation_id,
    p_user_id,
    p_register_number,
    p_campus_id,
    p_batch_id,
    p_semester_id,
    p_section_id
  );

  if v_result.student_profile_id is not null and exists (
    select 1
    from public.student_house_assignments assignment
    join public.academic_houses house on house.id = assignment.house_id
    where assignment.student_profile_id = v_result.student_profile_id
      and assignment.status = 'ACTIVE'
      and house.campus_id is distinct from p_campus_id
  ) then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if p_house_id is not null then
    if v_result.student_profile_id is null then
      raise exception 'STUDENT_NOT_FOUND';
    end if;
    perform public.assign_student_academic_house(
      v_result.student_profile_id,
      p_house_id,
      p_campus_id,
      'Assigned during admissions handover activation'
    );
  end if;

  return v_result;
end;
$$;

revoke all on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid, uuid, uuid, uuid)
  to authenticated;

comment on function public.academics_finalize_admission_student_handover(uuid, uuid, text, uuid, uuid, uuid, uuid, uuid) is
  'Academics enrol and activate. Args: confirmation, user, register number, campus, batch, semester, section, optional house. Does not default a semester. Rejects a null awarding university and a batch or section mapped to a different university. Errors: ACADEMICS_FORBIDDEN, ACADEMICS_NOT_FOUND, ACADEMICS_VALIDATION, ADMISSIONS_VALIDATION, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, CAMPUS_MISMATCH, HOUSE_NOT_FOUND, HOUSE_INACTIVE, STUDENT_NOT_FOUND.';
