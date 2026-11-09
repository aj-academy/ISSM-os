-- ISSM College OS
-- Optional intake university: confirmation-stage assignment + academics head correction.

create or replace function public.set_admission_application_awarding_university(
  p_application_id uuid,
  p_awarding_university_id uuid,
  p_reason text default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_applications%rowtype;
  v_row public.admission_applications%rowtype;
  v_univ public.admission_awarding_universities%rowtype;
  v_has_blocking_offer boolean;
begin
  if not (
    public.is_admissions_setup_manager()
    or public.is_admissions_confirmation_manager()
  ) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_before
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;
  if v_before.status = 'CANCELLED' then
    raise exception 'ADMISSIONS_VALIDATION: cancelled applications cannot change awarding university';
  end if;

  if exists (
    select 1 from public.admission_confirmations c
    where c.application_id = p_application_id
      and c.institution_id = v_inst
      and c.status = 'CONFIRMED'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is locked after admission confirmation';
  end if;

  select exists (
    select 1 from public.admission_offers o
    where o.application_id = p_application_id
      and o.institution_id = v_inst
      and o.status in ('ISSUED', 'ACCEPTED')
  ) into v_has_blocking_offer;

  if v_has_blocking_offer and v_before.awarding_university_id is not null then
    raise exception 'ADMISSIONS_VALIDATION: withdraw the issued/accepted offer before changing awarding university, then issue a new offer';
  end if;

  if p_awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;

  select * into v_univ
  from public.admission_awarding_universities
  where id = p_awarding_university_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: awarding university was not found';
  end if;
  if v_univ.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is inactive';
  end if;
  if not public.admission_awarding_university_allowed_for_offering(
    v_inst, v_before.admission_program_offering_id, p_awarding_university_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  if v_before.awarding_university_id is not distinct from p_awarding_university_id then
    return v_before;
  end if;

  update public.admission_applications
  set awarding_university_id = p_awarding_university_id,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_application_id
    and institution_id = v_inst
  returning * into v_row;

  update public.admission_offers
  set awarding_university_id = p_awarding_university_id,
      updated_by = auth.uid(),
      updated_at = now()
  where application_id = p_application_id
    and institution_id = v_inst
    and status in ('DRAFT', 'ISSUED', 'ACCEPTED')
    and (
      v_before.awarding_university_id is null
      or awarding_university_id is null
      or awarding_university_id = v_before.awarding_university_id
    );

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_AWARDING_UNIVERSITY_CHANGED',
    'ADMISSION_APPLICATION',
    v_row.id,
    jsonb_build_object(
      'awarding_university_id', v_before.awarding_university_id
    ),
    jsonb_build_object(
      'awarding_university_id', v_row.awarding_university_id,
      'awarding_university_code', v_univ.code,
      'awarding_university_name', v_univ.name,
      'reason', nullif(btrim(coalesce(p_reason, '')), '')
    )
  );

  return v_row;
end;
$$;

revoke all on function public.set_admission_application_awarding_university(uuid, uuid, text)
  from public, anon;
grant execute on function public.set_admission_application_awarding_university(uuid, uuid, text)
  to authenticated;

create or replace function public.update_confirmed_student_awarding_university(
  p_confirmation_id uuid,
  p_university_id uuid,
  p_reason text,
  p_client_request_id text default null
)
returns public.admission_confirmations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_conf public.admission_confirmations%rowtype;
  v_univ public.admission_awarding_universities%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_student_profile_id uuid;
  v_enrolment_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_academic_admin() then
    raise exception 'ACADEMICS_FORBIDDEN: you do not have access';
  end if;

  if char_length(v_reason) < 10 then
    raise exception 'ACADEMICS_VALIDATION: reason must be at least 10 characters';
  end if;

  if p_university_id is null then
    raise exception 'ACADEMICS_VALIDATION: Select an awarding university';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ACADEMICS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ACADEMICS_VALIDATION: only confirmed admissions can be corrected';
  end if;

  select * into v_univ
  from public.admission_awarding_universities
  where id = p_university_id
    and institution_id = v_inst;
  if not found or v_univ.status <> 'ACTIVE' then
    raise exception 'ACADEMICS_VALIDATION: awarding university is inactive or was not found';
  end if;
  if not public.admission_awarding_university_allowed_for_offering(
    v_inst, v_conf.admission_program_offering_id, p_university_id
  ) then
    raise exception 'ACADEMICS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  if v_conf.awarding_university_id is not distinct from p_university_id then
    return v_conf;
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  order by created_at desc
  limit 1;

  v_student_profile_id := v_handover.student_profile_id;

  select e.id into v_enrolment_id
  from public.student_academic_enrolments e
  where e.institution_id = v_inst
    and e.student_profile_id = v_student_profile_id
    and e.status = 'ACTIVE'
  order by e.effective_from desc nulls last, e.created_at desc
  limit 1;

  v_before := jsonb_build_object(
    'confirmation_id', v_conf.id,
    'application_id', v_conf.application_id,
    'awarding_university_id', v_conf.awarding_university_id,
    'snapshot_awarding_university_name', v_conf.snapshot_awarding_university_name,
    'snapshot_awarding_university_code', v_conf.snapshot_awarding_university_code,
    'student_profile_id', v_student_profile_id,
    'academic_enrolment_id', v_enrolment_id,
    'client_request_id', p_client_request_id
  );

  update public.admission_confirmations
  set awarding_university_id = p_university_id,
      snapshot_awarding_university_name = v_univ.name,
      snapshot_awarding_university_code = v_univ.code,
      updated_by = v_actor,
      updated_at = now()
  where id = p_confirmation_id
    and institution_id = v_inst
  returning * into v_conf;

  update public.admission_applications
  set awarding_university_id = p_university_id,
      updated_by = v_actor,
      updated_at = now()
  where id = v_conf.application_id
    and institution_id = v_inst;

  if v_enrolment_id is not null then
    -- student_academic_enrolments has updated_at/created_by/closed_by, not updated_by.
    update public.student_academic_enrolments
    set awarding_university_id = p_university_id,
        updated_at = now()
    where id = v_enrolment_id
      and institution_id = v_inst
      and student_profile_id = v_student_profile_id;
  end if;

  v_after := jsonb_build_object(
    'confirmation_id', v_conf.id,
    'application_id', v_conf.application_id,
    'awarding_university_id', v_conf.awarding_university_id,
    'snapshot_awarding_university_name', v_conf.snapshot_awarding_university_name,
    'snapshot_awarding_university_code', v_conf.snapshot_awarding_university_code,
    'student_profile_id', v_student_profile_id,
    'academic_enrolment_id', v_enrolment_id,
    'client_request_id', p_client_request_id
  );

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    v_inst,
    v_actor,
    'ACADEMIC_ADMIN',
    'CONFIRMED_STUDENT_AWARDING_UNIVERSITY_UPDATED',
    'ADMISSION_CONFIRMATION',
    v_conf.id,
    v_before,
    v_after,
    v_reason,
    jsonb_build_object(
      'module', 'ACADEMICS',
      'client_request_id', p_client_request_id
    )
  );

  return v_conf;
end;
$$;

revoke all on function public.update_confirmed_student_awarding_university(uuid, uuid, text, text)
  from public, anon;
grant execute on function public.update_confirmed_student_awarding_university(uuid, uuid, text, text)
  to authenticated;
