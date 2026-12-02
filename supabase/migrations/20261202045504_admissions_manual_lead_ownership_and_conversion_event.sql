-- Keep duplicate detection, creator/owner attribution, scope and assignment audit
-- in one transaction. This RPC is called only by the authorized server action.
create function public.admissions_create_staff_manual_lead(
  p_institution_id uuid,
  p_actor_user_id uuid,
  p_scope_id uuid,
  p_expected_counsellor boolean,
  p_explicit_owner_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_programme_id uuid,
  p_admission_program_offering_id uuid,
  p_source text,
  p_enquiry_summary text,
  p_next_follow_up_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_class text;
  v_is_counsellor boolean;
  v_owner uuid := p_explicit_owner_id;
  v_resolved jsonb;
  v_lead public.admission_leads%rowtype;
  v_previous_suppression text;
begin
  select u.data_class into v_actor_class
  from public.users u
  where u.id = p_actor_user_id and u.institution_id = p_institution_id and u.status = 'ACTIVE';
  if not found then
    raise exception 'ADMISSIONS_FORBIDDEN: active institution user required';
  end if;

  select exists (
    select 1 from public.admissions_staff_memberships m
    where m.institution_id = p_institution_id and m.user_id = p_actor_user_id
      and m.status = 'ACTIVE' and m.role_code = 'COUNSELLOR'
  ) into v_is_counsellor;
  if v_is_counsellor is distinct from p_expected_counsellor
     or (v_is_counsellor and p_explicit_owner_id is not null) then
    raise exception 'ADMISSIONS_FORBIDDEN: staff assignment authorization changed';
  end if;
  if v_is_counsellor then
    v_owner := p_actor_user_id;
  elsif v_owner is not null and not exists (
    select 1 from public.admissions_staff_memberships m
    join public.users u on u.id = m.user_id and u.institution_id = m.institution_id
    where m.institution_id = p_institution_id and m.user_id = v_owner
      and m.status = 'ACTIVE' and u.status = 'ACTIVE'
      and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: select an active Admissions assignee from this institution';
  end if;

  v_resolved := public.admissions_intake_resolve_and_create_lead(
    p_institution_id, p_first_name, p_middle_name, p_last_name, p_email, p_mobile,
    p_programme_id, p_admission_program_offering_id, p_source, p_enquiry_summary,
    null, null, 'STAFF_MANUAL', now()
  );
  if v_resolved->>'outcome' <> 'CREATED' then
    return v_resolved;
  end if;

  if (v_actor_class = 'TEST' and p_scope_id is null) or
     (p_scope_id is not null and not exists (
       select 1 from public.data_scopes s
       join public.data_scope_memberships m on m.scope_id = s.id
       where s.id = p_scope_id and s.institution_id = p_institution_id
         and s.kind = v_actor_class and m.user_id = p_actor_user_id
     )) then
    raise exception 'ADMISSIONS_FORBIDDEN: invalid staff operational scope';
  end if;

  -- LEAD_CREATED is retained for the admin inbox. Self-assignment is recorded
  -- in assignment history without publishing a counsellor-facing event.
  if v_is_counsellor then
    v_previous_suppression := current_setting('issm.suppress_lead_domain_events', true);
    perform set_config('issm.suppress_lead_domain_events', 'on', true);
  end if;
  update public.admission_leads
  set created_by = p_actor_user_id, updated_by = p_actor_user_id,
      assigned_to_user_id = v_owner, scope_id = p_scope_id,
      alternate_mobile = p_alternate_mobile, next_follow_up_at = p_next_follow_up_at
  where id = (v_resolved->'lead'->>'id')::uuid and institution_id = p_institution_id
  returning * into strict v_lead;
  if v_is_counsellor then
    perform set_config('issm.suppress_lead_domain_events', coalesce(v_previous_suppression, ''), true);
  end if;
  if v_owner is not null then
    insert into public.admission_lead_assignment_events (
      institution_id, lead_id, event_type, new_owner_user_id, assignment_mode, reason, performed_by
    ) values (
      p_institution_id, v_lead.id, 'LEAD_ASSIGNED', v_owner, 'MANUAL',
      case when v_is_counsellor then 'System: creating counsellor assigned automatically.'
           else 'System: manual first assignment.' end,
      p_actor_user_id
    );
  end if;
  return jsonb_set(v_resolved, '{lead}', to_jsonb(v_lead));
end;
$$;

revoke all on function public.admissions_create_staff_manual_lead(
  uuid, uuid, uuid, boolean, uuid, text, text, text, text, text, text, uuid, uuid, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.admissions_create_staff_manual_lead(
  uuid, uuid, uuid, boolean, uuid, text, text, text, text, text, text, uuid, uuid, text, text, timestamptz
) to service_role;

-- Match the application authorization precedence for staff who also hold a
-- platform or module admin role. Existing row policies still enforce institution and scope.
create or replace function public.admissions_lead_row_visible(p_assigned_to_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when not (select public.is_admissions_leads_reader()) then false
    when exists (
      select 1 from public.admissions_staff_memberships m
      where m.user_id = (select auth.uid())
        and m.institution_id = (select public.current_app_user_institution_id())
        and m.status = 'ACTIVE' and m.role_code = 'COUNSELLOR'
    ) then coalesce(p_assigned_to_user_id = (select auth.uid()), false)
    when p_assigned_to_user_id is null then (select public.is_admissions_unassigned_lead_viewer())
    when (select public.is_admissions_lead_ops_manager()) then true
    else p_assigned_to_user_id = (select auth.uid())
  end;
$$;

-- Preserve the existing authenticated conversion signature and grants.
create or replace function public.convert_admission_lead(
  p_lead_id uuid,
  p_applicant_id uuid,
  p_admission_program_offering_id uuid,
  p_create_applicant boolean,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_alternate_mobile text,
  p_date_of_birth date,
  p_awarding_university_id uuid default null
)
returns public.admission_leads
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_application public.admission_applications%rowtype;
  v_offering_id uuid;
begin
  if not public.is_admissions_leads_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.is_admissions_applications_writer() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access to create applications';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
    and institution_id = v_inst
    and deleted_at is null
    and public.admissions_lead_row_visible(assigned_to_user_id)
    and public.operational_scope_visible(scope_id)
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: lead was not found';
  end if;

  if v_lead.status = 'CONVERTED' then
    return v_lead;
  end if;

  if v_lead.status not in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') then
    raise exception 'ADMISSIONS_VALIDATION: only open leads can be converted';
  end if;

  v_offering_id := coalesce(p_admission_program_offering_id, v_lead.admission_program_offering_id);
  if v_offering_id is null then
    raise exception 'ADMISSIONS_VALIDATION: a programme offering is required for conversion';
  end if;

  if p_create_applicant then
    if length(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: email is required to create an applicant';
    end if;
    insert into public.admission_applicants (
      institution_id, first_name, middle_name, last_name,
      email, mobile, alternate_mobile, date_of_birth, status,
      created_by, updated_by
    ) values (
      v_inst,
      btrim(coalesce(nullif(btrim(coalesce(p_first_name, '')), ''), v_lead.first_name)),
      nullif(btrim(coalesce(p_middle_name, coalesce(v_lead.middle_name, ''))), ''),
      btrim(coalesce(nullif(btrim(coalesce(p_last_name, '')), ''), v_lead.last_name)),
      lower(btrim(coalesce(nullif(btrim(coalesce(p_email, '')), ''), coalesce(v_lead.email, '')))),
      btrim(coalesce(nullif(btrim(coalesce(p_mobile, '')), ''), v_lead.mobile)),
      nullif(btrim(coalesce(p_alternate_mobile, coalesce(v_lead.alternate_mobile, ''))), ''),
      p_date_of_birth,
      'ACTIVE',
      auth.uid(), auth.uid()
    )
    returning * into v_applicant;

    perform public.admissions_crm_write_required_audit(
      'APPLICANT_CREATED',
      'ADMISSION_APPLICANT',
      v_applicant.id,
      null,
      jsonb_build_object(
        'id', v_applicant.id,
        'email', v_applicant.email,
        'mobile', v_applicant.mobile,
        'status', v_applicant.status
      )
    );
  else
    if p_applicant_id is null then
      raise exception 'ADMISSIONS_VALIDATION: applicant is required when not creating a new applicant';
    end if;
    select * into v_applicant
    from public.admission_applicants
    where id = p_applicant_id
      and institution_id = v_inst
      and status = 'ACTIVE';
    if not found then
      raise exception 'ADMISSIONS_VALIDATION: applicant was not found in this institution';
    end if;
  end if;

  v_application := public.create_admission_application(
    v_applicant.id,
    v_offering_id,
    p_awarding_university_id
  );

  if nullif(btrim(v_application.application_number), '') is null or not exists (
    select 1 from public.admission_program_offerings o
    join public.programmes p on p.id = o.programme_id and p.institution_id = o.institution_id
    where o.id = v_application.admission_program_offering_id
      and o.institution_id = v_inst and nullif(btrim(p.name), '') is not null
  ) then
    raise exception 'ADMISSIONS_VALIDATION: application number and programme are required';
  end if;

  update public.admission_leads
  set status = 'CONVERTED',
      converted_applicant_id = v_applicant.id,
      converted_application_id = v_application.id,
      converted_at = now(),
      admission_program_offering_id = v_offering_id,
      programme_id = coalesce(programme_id, (
        select programme_id from public.admission_program_offerings where id = v_offering_id
      )),
      next_follow_up_at = null,
      updated_by = auth.uid()
  where id = v_lead.id
    and institution_id = v_inst
  returning * into v_lead;

  -- The application insert already emitted this event. Enrich it in the same
  -- transaction so the worker only sees a successfully created CRM conversion.
  update public.admission_domain_events
  set payload = payload || jsonb_build_object('converted_from_lead', true, 'lead_id', v_lead.id)
  where institution_id = v_inst
    and event_key = 'APPLICATION_CREATED:' || v_application.id::text;
  if not found then
    raise exception 'Application creation event was not recorded';
  end if;

  perform public.admissions_crm_write_required_audit(
    'LEAD_CONVERTED',
    'ADMISSION_LEAD',
    v_lead.id,
    null,
    jsonb_build_object(
      'id', v_lead.id,
      'converted_applicant_id', v_lead.converted_applicant_id,
      'converted_application_id', v_lead.converted_application_id,
      'converted_at', v_lead.converted_at,
      'awarding_university_id', v_application.awarding_university_id
    )
  );

  return v_lead;
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT: an active application already exists for this programme offering';
end;
$$;
