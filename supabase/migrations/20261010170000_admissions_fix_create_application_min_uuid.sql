-- ISSM College OS
-- Fix create_admission_application: Postgres has no min(uuid), which broke lead convert
-- and application create with "function min(uuid) does not exist".

create or replace function public.create_admission_application(
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_awarding_university_id uuid default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_applications%rowtype;
  v_number text;
  v_univ_id uuid := p_awarding_university_id;
  v_mapped_count integer;
  v_only_univ uuid;
begin
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if v_inst is null or p_applicant_id is null or p_admission_program_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: applicant and programme offering are required';
  end if;

  select count(*)::int
  into v_mapped_count
  from public.admission_program_offering_universities m
  join public.admission_awarding_universities u
    on u.id = m.awarding_university_id
   and u.institution_id = m.institution_id
  where m.institution_id = v_inst
    and m.admission_program_offering_id = p_admission_program_offering_id
    and m.status = 'ACTIVE'
    and u.status = 'ACTIVE';

  if v_mapped_count = 0 then
    -- Legacy offerings may have no mapping yet; leave null (blocked at confirm).
    v_univ_id := null;
  elsif v_mapped_count = 1 then
    select m.awarding_university_id
    into v_only_univ
    from public.admission_program_offering_universities m
    join public.admission_awarding_universities u
      on u.id = m.awarding_university_id
     and u.institution_id = m.institution_id
    where m.institution_id = v_inst
      and m.admission_program_offering_id = p_admission_program_offering_id
      and m.status = 'ACTIVE'
      and u.status = 'ACTIVE'
    limit 1;
    v_univ_id := coalesce(v_univ_id, v_only_univ);
  elsif v_univ_id is null then
    raise exception 'ADMISSIONS_VALIDATION: select an awarding university for this programme offering';
  end if;

  if v_univ_id is not null
     and not public.admission_awarding_university_allowed_for_offering(
       v_inst, p_admission_program_offering_id, v_univ_id
     ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  v_number := public.admissions_next_application_number(v_inst);

  insert into public.admission_applications (
    institution_id,
    applicant_id,
    admission_program_offering_id,
    awarding_university_id,
    application_number,
    status,
    submitted_at,
    created_by,
    updated_by
  ) values (
    v_inst,
    p_applicant_id,
    p_admission_program_offering_id,
    v_univ_id,
    v_number,
    'DRAFT',
    null,
    auth.uid(),
    auth.uid()
  )
  returning * into v_row;

  perform public.admissions_crm_write_required_audit(
    'APPLICATION_CREATED',
    'ADMISSION_APPLICATION',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_number', v_row.application_number,
      'applicant_id', v_row.applicant_id,
      'admission_program_offering_id', v_row.admission_program_offering_id,
      'awarding_university_id', v_row.awarding_university_id,
      'status', v_row.status
    )
  );

  return v_row;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;

revoke all on function public.create_admission_application(uuid, uuid, uuid) from public, anon;
grant execute on function public.create_admission_application(uuid, uuid, uuid) to authenticated;
