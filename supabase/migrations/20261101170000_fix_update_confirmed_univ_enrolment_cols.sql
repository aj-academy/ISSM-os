-- ISSM College OS
-- Forward fix: student_academic_enrolments has updated_at but no updated_by.
-- Academics Head university correction must not reference a missing column.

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
